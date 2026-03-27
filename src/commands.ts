import * as vscode from 'vscode';
import * as path from 'path';
import { NoteStore } from './noteStore';
import { Note } from './types';

export function registerCommands(
  context: vscode.ExtensionContext,
  noteStore: NoteStore,
  workspaceFolder: vscode.WorkspaceFolder
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('codeNotes.addNote', () => addNote(noteStore, workspaceFolder)),
    vscode.commands.registerCommand('codeNotes.editNote', (arg?: string | Note) => editNote(noteStore, workspaceFolder, arg)),
    vscode.commands.registerCommand('codeNotes.removeNote', (arg?: string | Note) => removeNote(noteStore, workspaceFolder, arg)),
    vscode.commands.registerCommand('codeNotes.goToNote', (note?: Note) => goToNote(workspaceFolder, note)),
    vscode.commands.registerCommand('codeNotes.refreshNotes', () => {
      // The tree provider listens to onDidChangeNotes, so just force a reload
      // by firing the event (the store already watches the file)
    }),
  );
}

function getRelativePath(uri: vscode.Uri, workspaceFolder: vscode.WorkspaceFolder): string {
  return path.relative(workspaceFolder.uri.fsPath, uri.fsPath).replace(/\\/g, '/');
}

function findNoteAtCursor(noteStore: NoteStore, workspaceFolder: vscode.WorkspaceFolder): Note | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) { return undefined; }
  const relativePath = getRelativePath(editor.document.uri, workspaceFolder);
  const line = editor.selection.active.line;
  const notes = noteStore.getNotesAtLine(relativePath, line);
  return notes[0];
}

function resolveNote(noteStore: NoteStore, workspaceFolder: vscode.WorkspaceFolder, arg?: string | Note): Note | undefined {
  if (!arg) {
    return findNoteAtCursor(noteStore, workspaceFolder);
  }
  if (typeof arg === 'string') {
    return noteStore.getAllNotes().find(n => n.id === arg);
  }
  return arg;
}

async function addNote(noteStore: NoteStore, workspaceFolder: vscode.WorkspaceFolder): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage('Open a file to add a note.');
    return;
  }

  const selection = editor.selection;
  const lineStart = selection.start.line;
  const lineEnd = selection.end.line;
  const selectedText = editor.document.getText(selection) || editor.document.lineAt(lineStart).text.trim();

  const content = await vscode.window.showInputBox({
    prompt: 'Enter your note',
    placeHolder: 'Type a note for this line...',
  });
  if (content === undefined) { return; } // cancelled

  const relativePath = getRelativePath(editor.document.uri, workspaceFolder);
  await noteStore.addNote({
    filePath: relativePath,
    lineStart,
    lineEnd,
    selectedText,
    content,
  });
}

async function editNote(noteStore: NoteStore, workspaceFolder: vscode.WorkspaceFolder, arg?: string | Note): Promise<void> {
  const note = resolveNote(noteStore, workspaceFolder, arg);
  if (!note) {
    vscode.window.showWarningMessage('No note found at cursor position.');
    return;
  }

  const content = await vscode.window.showInputBox({
    prompt: 'Edit your note',
    value: note.content,
  });
  if (content === undefined) { return; }

  await noteStore.updateNote(note.id, { content });
}

async function removeNote(noteStore: NoteStore, workspaceFolder: vscode.WorkspaceFolder, arg?: string | Note): Promise<void> {
  const note = resolveNote(noteStore, workspaceFolder, arg);
  if (!note) {
    vscode.window.showWarningMessage('No note found at cursor position.');
    return;
  }

  await noteStore.removeNote(note.id);
}

async function goToNote(workspaceFolder: vscode.WorkspaceFolder, note?: Note): Promise<void> {
  if (!note) { return; }
  const uri = vscode.Uri.joinPath(workspaceFolder.uri, note.filePath);
  const doc = await vscode.workspace.openTextDocument(uri);
  const editor = await vscode.window.showTextDocument(doc);
  const range = new vscode.Range(note.lineStart, 0, note.lineEnd, 0);
  editor.selection = new vscode.Selection(range.start, range.start);
  editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
}
