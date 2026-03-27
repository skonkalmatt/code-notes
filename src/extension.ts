import * as vscode from 'vscode';
import { NoteStore } from './noteStore';
import { DecorationManager } from './decorationManager';
import { NoteTracker } from './noteTracker';
import { NotesTreeProvider } from './notesTreeProvider';
import { registerCommands } from './commands';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) {
    return; // No workspace open
  }

  // Core store
  const noteStore = new NoteStore(workspaceFolder);
  await noteStore.initialize();
  context.subscriptions.push(noteStore);

  // Decorations (gutter icons + hover)
  const decorationManager = new DecorationManager(noteStore, workspaceFolder, context.extensionUri);
  context.subscriptions.push(decorationManager);

  // Line tracker
  const noteTracker = new NoteTracker(noteStore, workspaceFolder);
  noteTracker.initialize();
  context.subscriptions.push(noteTracker);

  // Sidebar tree view
  const treeProvider = new NotesTreeProvider(noteStore);
  const treeView = vscode.window.createTreeView('codeNotesView', {
    treeDataProvider: treeProvider,
    showCollapseAll: true,
  });
  context.subscriptions.push(treeView, treeProvider);

  // Commands
  registerCommands(context, noteStore, workspaceFolder);

  // Event wiring
  noteStore.onDidChangeNotes(() => decorationManager.updateAllEditors());

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(editor => {
      if (editor) {
        decorationManager.updateDecorations(editor);
        decorationManager.updateContextKey(editor);
      }
    }),
    vscode.window.onDidChangeTextEditorSelection(e => {
      decorationManager.updateContextKey(e.textEditor);
    }),
    vscode.workspace.onDidChangeTextDocument(e => {
      const editor = vscode.window.activeTextEditor;
      if (editor && editor.document === e.document) {
        decorationManager.scheduleUpdate(editor);
      }
    }),
  );

  // Initial decoration pass
  decorationManager.updateAllEditors();
}

export function deactivate(): void {
  // Cleanup handled by context.subscriptions
}
