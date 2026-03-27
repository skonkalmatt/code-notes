import * as vscode from 'vscode';
import * as path from 'path';
import { NoteStore } from './noteStore';

export class NoteTracker {
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private disposables: vscode.Disposable[] = [];

  constructor(
    private noteStore: NoteStore,
    private workspaceFolder: vscode.WorkspaceFolder
  ) {}

  initialize(): void {
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument(e => this.onDocumentChange(e)),
      vscode.workspace.onDidOpenTextDocument(doc => this.onDocumentOpen(doc)),
    );

    // File rename/delete handlers
    this.disposables.push(
      vscode.workspace.onDidRenameFiles(e => this.onFilesRenamed(e)),
      vscode.workspace.onDidDeleteFiles(e => this.onFilesDeleted(e)),
    );
  }

  private getRelativePath(uri: vscode.Uri): string | undefined {
    const wsRoot = this.workspaceFolder.uri.fsPath;
    if (!uri.fsPath.startsWith(wsRoot)) { return undefined; }
    return path.relative(wsRoot, uri.fsPath).replace(/\\/g, '/');
  }

  private onDocumentChange(event: vscode.TextDocumentChangeEvent): void {
    const relativePath = this.getRelativePath(event.document.uri);
    if (!relativePath) { return; }

    const notes = this.noteStore.getNotesForFile(relativePath);
    if (notes.length === 0) { return; }

    // Process each content change and shift note lines accordingly
    for (const change of event.contentChanges) {
      const changeStartLine = change.range.start.line;
      const changeEndLine = change.range.end.line;
      const newLineCount = change.text.split('\n').length - 1;
      const oldLineCount = changeEndLine - changeStartLine;
      const lineDelta = newLineCount - oldLineCount;

      if (lineDelta === 0) { continue; }

      for (const note of notes) {
        if (note.lineStart > changeEndLine) {
          // Note is entirely below the change — shift it
          note.lineStart += lineDelta;
          note.lineEnd += lineDelta;
        } else if (note.lineEnd >= changeStartLine && note.lineStart <= changeEndLine) {
          // Note overlaps the change — adjust end line
          note.lineEnd = Math.max(note.lineStart, note.lineEnd + lineDelta);
        }
      }
    }

    // Debounce save
    this.scheduleSave(notes);
  }

  private scheduleSave(notes: { id: string; lineStart: number; lineEnd: number }[]): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.noteStore.bulkUpdateLines(
        notes.map(n => ({ id: n.id, lineStart: n.lineStart, lineEnd: n.lineEnd }))
      );
    }, 500);
  }

  private onDocumentOpen(document: vscode.TextDocument): void {
    const relativePath = this.getRelativePath(document.uri);
    if (!relativePath) { return; }

    const notes = this.noteStore.getNotesForFile(relativePath);
    const updates: Array<{ id: string; lineStart: number; lineEnd: number }> = [];

    for (const note of notes) {
      if (!note.selectedText) { continue; }

      // Check if the anchor text is still at the expected line
      const expectedLine = document.lineAt(
        Math.min(note.lineStart, document.lineCount - 1)
      ).text;
      if (expectedLine.includes(note.selectedText.split('\n')[0])) {
        continue; // Still in place
      }

      // Search nearby (±20 lines)
      const newLine = this.findAnchorText(document, note.selectedText, note.lineStart, 20);
      if (newLine !== undefined) {
        const delta = newLine - note.lineStart;
        updates.push({
          id: note.id,
          lineStart: note.lineStart + delta,
          lineEnd: note.lineEnd + delta,
        });
        continue;
      }

      // Search entire file
      const globalLine = this.findAnchorText(document, note.selectedText, 0, document.lineCount);
      if (globalLine !== undefined) {
        const delta = globalLine - note.lineStart;
        updates.push({
          id: note.id,
          lineStart: note.lineStart + delta,
          lineEnd: note.lineEnd + delta,
        });
      }
      // If not found, leave note at its stored position (orphaned)
    }

    if (updates.length > 0) {
      this.noteStore.bulkUpdateLines(updates);
    }
  }

  private findAnchorText(
    document: vscode.TextDocument,
    selectedText: string,
    centerLine: number,
    radius: number
  ): number | undefined {
    const firstLine = selectedText.split('\n')[0];
    const startSearch = Math.max(0, centerLine - radius);
    const endSearch = Math.min(document.lineCount - 1, centerLine + radius);

    for (let i = startSearch; i <= endSearch; i++) {
      if (document.lineAt(i).text.includes(firstLine)) {
        return i;
      }
    }
    return undefined;
  }

  private async onFilesRenamed(event: vscode.FileRenameEvent): Promise<void> {
    for (const { oldUri, newUri } of event.files) {
      const oldPath = this.getRelativePath(oldUri);
      const newPath = this.getRelativePath(newUri);
      if (oldPath && newPath) {
        await this.noteStore.updateFilePath(oldPath, newPath);
      }
    }
  }

  private async onFilesDeleted(_event: vscode.FileDeleteEvent): Promise<void> {
    // Don't auto-delete notes for deleted files — they become orphaned
    // and can be cleaned up manually from the sidebar
  }

  dispose(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
