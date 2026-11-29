import type { CanvasSnapshot } from '@/components/canvas-editor'
import type { Note } from '@/lib/notebook'

export const WORKSPACE_BACKUP_FORMAT = 'vedoy-infinite-canvas-workspace'
export const WORKSPACE_BACKUP_VERSION = 1
export const MAX_WORKSPACE_BACKUP_BYTES = 250 * 1024 * 1024

export type WorkspaceBackup = {
  format: typeof WORKSPACE_BACKUP_FORMAT
  version: typeof WORKSPACE_BACKUP_VERSION
  exportedAt: string
  activeNoteId: string
  activeSnapshot: CanvasSnapshot
  notes: Note[]
}

export function makeWorkspaceBackup(notes: Note[], activeNoteId: string, activeSnapshot: CanvasSnapshot): WorkspaceBackup {
  const withCurrentScene = mapNotes(notes, (note) => note.id === activeNoteId ? { ...note, snapshot: activeSnapshot } : note)
  return {
    format: WORKSPACE_BACKUP_FORMAT,
    version: WORKSPACE_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    activeNoteId,
    activeSnapshot,
    notes: withCurrentScene,
  }
}

export function parseWorkspaceBackup(text: string): WorkspaceBackup {
  if (new TextEncoder().encode(text).byteLength > MAX_WORKSPACE_BACKUP_BYTES) throw new Error('Sikkerhetskopien er større enn 250 MB.')
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { throw new Error('Filen er ikke gyldig JSON.') }
  if (!parsed || typeof parsed !== 'object') throw new Error('Filen inneholder ikke en Canvas-sikkerhetskopi.')
  const candidate = parsed as Partial<WorkspaceBackup>
  if (candidate.format !== WORKSPACE_BACKUP_FORMAT || candidate.version !== WORKSPACE_BACKUP_VERSION) throw new Error('Filformatet eller versjonen støttes ikke.')
  if (!Array.isArray(candidate.notes) || !candidate.activeSnapshot || !Array.isArray(candidate.activeSnapshot.elements) || !candidate.activeSnapshot.appState || typeof candidate.activeSnapshot.appState !== 'object' || !candidate.activeSnapshot.files || typeof candidate.activeSnapshot.files !== 'object' || typeof candidate.activeNoteId !== 'string') {
    throw new Error('Sikkerhetskopien mangler tavle- eller bokdata.')
  }
  validateNotes(candidate.notes)
  return candidate as WorkspaceBackup
}

/** Add an imported workspace without replacing any existing note. All IDs are remapped when needed. */
export function mergeWorkspaceNotes(current: Note[], incoming: Note[]): { notes: Note[]; idMap: Map<string, string> } {
  const occupied = new Set<string>()
  visitNotes(current, (note) => occupied.add(note.id))
  const idMap = new Map<string, string>()
  visitNotes(incoming, (note) => {
    if (!idMap.has(note.id)) {
      let next = note.id
      while (occupied.has(next)) next = `${note.id}-import-${makeIdSuffix()}`
      occupied.add(next)
      idMap.set(note.id, next)
    }
  })
  const remap = (note: Note): Note => {
    const id = idMap.get(note.id) ?? note.id
    const copy = structuredClone(note)
    copy.id = id
    if (copy.contentHtml) copy.contentHtml = remapCanvasEmbedIds(copy.contentHtml, idMap)
    if (copy.snapshot) copy.snapshot = remapSnapshotReferences(copy.snapshot, idMap)
    if (copy.children) copy.children = copy.children.map(remap)
    // Ownership metadata belongs to the destination account, never to the backup.
    delete copy.ownerId
    delete copy.shared
    delete copy.canEdit
    return copy
  }
  return { notes: [...current, ...incoming.map(remap)], idMap }
}

function remapSnapshotReferences(snapshot: CanvasSnapshot, idMap: Map<string, string>): CanvasSnapshot {
  const cloned = structuredClone(snapshot) as CanvasSnapshot
  for (const element of cloned.elements as Array<{ customData?: Record<string, unknown> }>) {
    const oldId = element.customData?.vedoyBookId
    if (typeof oldId === 'string' && idMap.has(oldId)) element.customData = { ...element.customData, vedoyBookId: idMap.get(oldId) }
  }
  return cloned
}

export function remapWorkspaceSnapshot(snapshot: CanvasSnapshot, idMap: Map<string, string>): CanvasSnapshot {
  return remapSnapshotReferences(snapshot, idMap)
}

function remapCanvasEmbedIds(html: string, idMap: Map<string, string>): string {
  return html.replace(/(data-canvas-embed\s*=\s*)(["'])([^"']+)\2/gi, (match, prefix: string, quote: string, id: string) => `${prefix}${quote}${idMap.get(id) ?? id}${quote}`)
}

function validateNotes(notes: unknown[]): asserts notes is Note[] {
  const ids = new Set<string>()
  const visit = (items: unknown[], depth: number) => {
    if (depth > 50 || items.length > 100_000) throw new Error('Bokstrukturen er for stor eller for dyp.')
    for (const value of items) {
      if (!value || typeof value !== 'object') throw new Error('En bok eller side har ugyldige data.')
      const note = value as Partial<Note>
      if (typeof note.id !== 'string' || !note.id || typeof note.title !== 'string' || !Array.isArray(note.children ?? [])) throw new Error('En bok eller side mangler ID, tittel eller gyldig struktur.')
      if (ids.has(note.id)) throw new Error('Sikkerhetskopien inneholder gjentatte side-ID-er.')
      ids.add(note.id)
      if (note.content !== undefined && typeof note.content !== 'string') throw new Error('En tekstside inneholder ugyldige data.')
      if (note.contentHtml !== undefined && typeof note.contentHtml !== 'string') throw new Error('En side med bilder eller formatering inneholder ugyldige data.')
      if (note.snapshot !== undefined && (!Array.isArray(note.snapshot.elements) || !note.snapshot.appState || !note.snapshot.files)) throw new Error('En innebygd tavle inneholder ugyldige data.')
      visit(note.children ?? [], depth + 1)
    }
  }
  visit(notes, 0)
}

function visitNotes(notes: Note[], visitor: (note: Note) => void) {
  for (const note of notes) { visitor(note); if (note.children) visitNotes(note.children, visitor) }
}

function mapNotes(notes: Note[], map: (note: Note) => Note): Note[] {
  return notes.map((note) => map({ ...note, children: note.children ? mapNotes(note.children, map) : note.children }))
}

function makeIdSuffix() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)
}
