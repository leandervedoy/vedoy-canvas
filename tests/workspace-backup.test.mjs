import test from 'node:test'
import assert from 'node:assert/strict'
import {
  makeWorkspaceBackup,
  mergeWorkspaceNotes,
  parseWorkspaceBackup,
  remapWorkspaceSnapshot,
} from '../lib/workspace-backup.ts'

const snapshot = (text) => ({
  elements: [{ id: 'element-1', type: 'text', text, customData: { vedoyBookId: 'book-1' } }],
  appState: { viewBackgroundColor: '#ffffff' },
  files: { image1: { id: 'image1', dataURL: 'data:image/png;base64,aGVsbG8=', mimeType: 'image/png' } },
})

test('backup serializes all notes, text, nested pages, HTML images and current canvas files', () => {
  const notes = [{ id: 'book-1', title: 'Book', kind: 'folder', children: [{ id: 'page-1', title: 'Text + image', kind: 'file', content: 'body', contentHtml: '<img src="data:image/png;base64,aGVsbG8=">', snapshot: snapshot('page scene') }] }]
  const backup = makeWorkspaceBackup(notes, 'page-1', snapshot('active scene'))
  const restored = parseWorkspaceBackup(JSON.stringify(backup))
  assert.equal(restored.notes[0].children[0].content, 'body')
  assert.match(restored.notes[0].children[0].contentHtml, /data:image\/png/)
  assert.equal(restored.notes[0].children[0].snapshot.files.image1.dataURL, 'data:image/png;base64,aGVsbG8=')
  assert.equal(restored.activeSnapshot.elements[0].text, 'active scene')
})

test('import merges without replacing existing notes and remaps collisions and internal references', () => {
  const existing = [{ id: 'book-1', title: 'Existing', kind: 'folder', children: [{ id: 'page-1', title: 'Existing page', kind: 'file' }] }]
  const imported = [{ id: 'book-1', title: 'Imported', kind: 'folder', children: [{ id: 'page-1', title: 'Page', kind: 'file', contentHtml: '<figure data-canvas-embed="page-1"></figure>', snapshot: snapshot('embedded') }] }]
  const result = mergeWorkspaceNotes(existing, imported)
  assert.equal(result.notes.length, 2)
  assert.equal(result.notes[0].title, 'Existing')
  const restoredBook = result.notes[1]
  const restoredPage = restoredBook.children[0]
  assert.notEqual(restoredBook.id, 'book-1')
  assert.notEqual(restoredPage.id, 'page-1')
  assert.ok(restoredPage.contentHtml.includes(`data-canvas-embed="${restoredPage.id}"`))
  assert.equal(restoredPage.snapshot.elements[0].customData.vedoyBookId, restoredBook.id)
  const activeCanvas = remapWorkspaceSnapshot(snapshot('active'), result.idMap)
  assert.equal(activeCanvas.elements[0].customData.vedoyBookId, restoredBook.id)
  assert.equal(activeCanvas.files.image1.dataURL, 'data:image/png;base64,aGVsbG8=')
  assert.equal(imported[0].id, 'book-1', 'source data remains unchanged')
})

test('rejects unrelated, unsupported and structurally invalid JSON', () => {
  assert.throws(() => parseWorkspaceBackup('{"hello":true}'), /formatet eller versjonen/)
  assert.throws(() => parseWorkspaceBackup(JSON.stringify({ format: 'vedoy-infinite-canvas-workspace', version: 99, notes: [] })), /formatet eller versjonen/)
  assert.throws(() => parseWorkspaceBackup(JSON.stringify({ format: 'vedoy-infinite-canvas-workspace', version: 1, notes: [{ id: 'x' }], activeNoteId: 'x', activeSnapshot: snapshot('x') })), /mangler ID/)
  assert.throws(() => parseWorkspaceBackup(JSON.stringify({ format: 'vedoy-infinite-canvas-workspace', version: 1, notes: [{ id: 'same', title: 'One' }, { id: 'same', title: 'Two' }], activeNoteId: 'same', activeSnapshot: snapshot('x') })), /gjentatte side-ID-er/)
})
