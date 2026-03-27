import * as vscode from 'vscode';
import { NoteStore } from './noteStore';
import { Note } from './types';

type TreeItem = FileGroupItem | NoteItem;

class FileGroupItem extends vscode.TreeItem {
  constructor(
    public readonly filePath: string,
    public readonly noteCount: number
  ) {
    super(filePath, vscode.TreeItemCollapsibleState.Expanded);
    this.description = `${noteCount} note${noteCount === 1 ? '' : 's'}`;
    this.iconPath = vscode.ThemeIcon.File;
    this.resourceUri = vscode.Uri.file(filePath); // enables file icon theming
    this.contextValue = 'fileGroup';
  }
}

class NoteItem extends vscode.TreeItem {
  constructor(public readonly note: Note) {
    const truncated = note.content.length > 60
      ? note.content.substring(0, 57) + '...'
      : note.content;
    super(truncated, vscode.TreeItemCollapsibleState.None);

    this.description = `Line ${note.lineStart + 1}`;
    this.tooltip = note.content;
    this.iconPath = new vscode.ThemeIcon('note');
    this.contextValue = 'noteItem';

    this.command = {
      command: 'codeNotes.goToNote',
      title: 'Go to Note',
      arguments: [note],
    };
  }
}

export class NotesTreeProvider implements vscode.TreeDataProvider<TreeItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<TreeItem | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private noteStore: NoteStore) {
    noteStore.onDidChangeNotes(() => this.refresh());
  }

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  getTreeItem(element: TreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: TreeItem): TreeItem[] {
    if (!element) {
      // Root level: group by file
      const notes = this.noteStore.getAllNotes();
      const fileMap = new Map<string, Note[]>();
      for (const note of notes) {
        const list = fileMap.get(note.filePath) || [];
        list.push(note);
        fileMap.set(note.filePath, list);
      }

      const groups: FileGroupItem[] = [];
      for (const [filePath, fileNotes] of fileMap) {
        groups.push(new FileGroupItem(filePath, fileNotes.length));
      }
      return groups.sort((a, b) => a.filePath.localeCompare(b.filePath));
    }

    if (element instanceof FileGroupItem) {
      const notes = this.noteStore.getNotesForFile(element.filePath);
      return notes
        .sort((a, b) => a.lineStart - b.lineStart)
        .map(n => new NoteItem(n));
    }

    return [];
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }
}
