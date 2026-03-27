import * as vscode from 'vscode';
import * as path from 'path';
import { NoteStore } from './noteStore';

const INLINE_MAX_LENGTH = 60;

export class DecorationManager {
  private collapsedType: vscode.TextEditorDecorationType;
  private expandedType: vscode.TextEditorDecorationType;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private hoverProviderDisposable: vscode.Disposable;
  private activeLine: number = -1;

  constructor(
    private noteStore: NoteStore,
    private workspaceFolder: vscode.WorkspaceFolder,
    extensionUri: vscode.Uri
  ) {
    const gutterIcon = {
      gutterIconPath: vscode.Uri.joinPath(extensionUri, 'resources', 'icons', 'note-icon.svg'),
      gutterIconSize: 'contain',
      overviewRulerColor: new vscode.ThemeColor('editorInfo.foreground'),
      overviewRulerLane: vscode.OverviewRulerLane.Right,
    };

    // Collapsed: just the ▸ caret
    this.collapsedType = vscode.window.createTextEditorDecorationType(gutterIcon);

    // Expanded: gutter icon is on the collapsed lines, this is purely for the expanded after-text
    this.expandedType = vscode.window.createTextEditorDecorationType({});

    this.hoverProviderDisposable = vscode.languages.registerHoverProvider(
      { scheme: 'file' },
      { provideHover: (doc, pos) => this.provideHover(doc, pos) }
    );
  }

  private provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const relativePath = this.getRelativePath(document.uri);
    if (!relativePath) { return undefined; }

    const notes = this.noteStore.getNotesAtLine(relativePath, position.line);
    if (notes.length === 0) { return undefined; }

    const md = new vscode.MarkdownString('', true);
    md.isTrusted = true;
    md.supportThemeIcons = true;

    for (let i = 0; i < notes.length; i++) {
      const note = notes[i];
      if (i > 0) { md.appendMarkdown('\n\n---\n\n'); }

      md.appendMarkdown(`$(note) &nbsp;${note.content}\n\n`);
      md.appendMarkdown(
        `$(edit) [Edit](command:codeNotes.editNote?${encodeURIComponent(JSON.stringify(note.id))})` +
        ` &nbsp;&nbsp; ` +
        `$(trash) [Remove](command:codeNotes.removeNote?${encodeURIComponent(JSON.stringify(note.id))})`
      );
    }

    return new vscode.Hover(md);
  }

  updateAllEditors(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      this.updateDecorations(editor);
    }
  }

  updateDecorations(editor: vscode.TextEditor): void {
    const relativePath = this.getRelativePath(editor.document.uri);
    if (!relativePath) {
      editor.setDecorations(this.collapsedType, []);
      editor.setDecorations(this.expandedType, []);
      return;
    }

    const cursorLine = editor.selection.active.line;
    const notes = this.noteStore.getNotesForFile(relativePath);

    const collapsed: vscode.DecorationOptions[] = [];
    const expanded: vscode.DecorationOptions[] = [];

    for (const note of notes) {
      const startLine = Math.max(0, Math.min(note.lineStart, editor.document.lineCount - 1));
      const endLine = Math.max(0, Math.min(note.lineEnd, editor.document.lineCount - 1));
      const lineEnd = editor.document.lineAt(endLine).text.length;
      const range = new vscode.Range(startLine, 0, endLine, lineEnd);

      const isActive = cursorLine >= startLine && cursorLine <= endLine;

      if (isActive) {
        // Expanded — show ▾ + note content
        const truncated = note.content.length > INLINE_MAX_LENGTH
          ? note.content.substring(0, INLINE_MAX_LENGTH - 1) + '\u2026'
          : note.content;

        expanded.push({
          range,
          renderOptions: {
            after: {
              contentText: `  \u25BE ${truncated}`,
              color: new vscode.ThemeColor('editorCodeLens.foreground'),
              fontStyle: 'italic',
              margin: '0 0 0 1em',
            },
          },
        });
        // Still show gutter icon
        collapsed.push({ range });
      } else {
        // Collapsed — just ▸ caret
        collapsed.push({
          range,
          renderOptions: {
            after: {
              contentText: '  \u25B8',
              color: new vscode.ThemeColor('editorCodeLens.foreground'),
              margin: '0 0 0 1em',
            },
          },
        });
      }
    }

    editor.setDecorations(this.collapsedType, collapsed);
    editor.setDecorations(this.expandedType, expanded);
  }

  updateContextKey(editor: vscode.TextEditor): void {
    const relativePath = this.getRelativePath(editor.document.uri);
    if (!relativePath) {
      vscode.commands.executeCommand('setContext', 'codeNotes.lineHasNote', false);
      return;
    }
    const line = editor.selection.active.line;
    const hasNote = this.noteStore.getNotesAtLine(relativePath, line).length > 0;
    vscode.commands.executeCommand('setContext', 'codeNotes.lineHasNote', hasNote);

    // Re-render if cursor moved to/from a noted line
    if (line !== this.activeLine) {
      this.activeLine = line;
      this.updateDecorations(editor);
    }
  }

  scheduleUpdate(editor: vscode.TextEditor): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => this.updateDecorations(editor), 100);
  }

  private getRelativePath(uri: vscode.Uri): string | undefined {
    const wsRoot = this.workspaceFolder.uri.fsPath;
    if (!uri.fsPath.startsWith(wsRoot)) { return undefined; }
    return path.relative(wsRoot, uri.fsPath).replace(/\\/g, '/');
  }

  dispose(): void {
    this.collapsedType.dispose();
    this.expandedType.dispose();
    this.hoverProviderDisposable.dispose();
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
  }
}
