import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { Note, NotesFile } from './types';

export class NoteStore {
  private notes: Note[] = [];
  private watcher: vscode.FileSystemWatcher | undefined;
  private saving = false;

  private readonly _onDidChangeNotes = new vscode.EventEmitter<void>();
  readonly onDidChangeNotes = this._onDidChangeNotes.event;

  constructor(private workspaceFolder: vscode.WorkspaceFolder) {}

  async initialize(): Promise<void> {
    await this.load();
    this.setupWatcher();
  }

  private get notesFileUri(): vscode.Uri {
    return vscode.Uri.joinPath(this.workspaceFolder.uri, '.vscode', 'notes.json');
  }

  private async load(): Promise<void> {
    try {
      const data = await vscode.workspace.fs.readFile(this.notesFileUri);
      const parsed: NotesFile = JSON.parse(Buffer.from(data).toString('utf-8'));
      if (parsed.version === 1 && Array.isArray(parsed.notes)) {
        this.notes = parsed.notes;
      }
    } catch {
      // File doesn't exist yet — start empty
      this.notes = [];
    }
  }

  private async save(): Promise<void> {
    this.saving = true;
    try {
      const file: NotesFile = { version: 1, notes: this.notes };
      const content = JSON.stringify(file, null, 2) + '\n';
      const dirUri = vscode.Uri.joinPath(this.workspaceFolder.uri, '.vscode');
      try {
        await vscode.workspace.fs.stat(dirUri);
      } catch {
        await vscode.workspace.fs.createDirectory(dirUri);
      }
      await vscode.workspace.fs.writeFile(this.notesFileUri, Buffer.from(content, 'utf-8'));
    } finally {
      // Small delay so the watcher doesn't re-trigger on our own save
      setTimeout(() => { this.saving = false; }, 200);
    }
  }

  private setupWatcher(): void {
    this.watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(this.workspaceFolder, '.vscode/notes.json')
    );
    const reload = async () => {
      if (this.saving) { return; }
      await this.load();
      this._onDidChangeNotes.fire();
    };
    this.watcher.onDidChange(reload);
    this.watcher.onDidCreate(reload);
    this.watcher.onDidDelete(async () => {
      if (this.saving) { return; }
      this.notes = [];
      this._onDidChangeNotes.fire();
    });
  }

  getAllNotes(): readonly Note[] {
    return this.notes;
  }

  getNotesForFile(relativePath: string): Note[] {
    return this.notes.filter(n => n.filePath === relativePath);
  }

  getNotesAtLine(relativePath: string, line: number): Note[] {
    return this.notes.filter(
      n => n.filePath === relativePath && n.lineStart <= line && n.lineEnd >= line
    );
  }

  async addNote(note: Omit<Note, 'id' | 'createdAt' | 'updatedAt'>): Promise<Note> {
    const now = new Date().toISOString();
    const full: Note = {
      ...note,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.notes.push(full);
    await this.save();
    this._onDidChangeNotes.fire();
    return full;
  }

  async updateNote(id: string, updates: Partial<Pick<Note, 'content' | 'lineStart' | 'lineEnd' | 'selectedText' | 'filePath'>>): Promise<void> {
    const note = this.notes.find(n => n.id === id);
    if (!note) { return; }
    Object.assign(note, updates, { updatedAt: new Date().toISOString() });
    await this.save();
    this._onDidChangeNotes.fire();
  }

  async removeNote(id: string): Promise<void> {
    this.notes = this.notes.filter(n => n.id !== id);
    await this.save();
    this._onDidChangeNotes.fire();
  }

  async bulkUpdateLines(updates: Array<{ id: string; lineStart: number; lineEnd: number }>): Promise<void> {
    let changed = false;
    for (const u of updates) {
      const note = this.notes.find(n => n.id === u.id);
      if (note && (note.lineStart !== u.lineStart || note.lineEnd !== u.lineEnd)) {
        note.lineStart = u.lineStart;
        note.lineEnd = u.lineEnd;
        changed = true;
      }
    }
    if (changed) {
      await this.save();
      this._onDidChangeNotes.fire();
    }
  }

  async updateFilePath(oldPath: string, newPath: string): Promise<void> {
    let changed = false;
    for (const note of this.notes) {
      if (note.filePath === oldPath) {
        note.filePath = newPath;
        changed = true;
      }
    }
    if (changed) {
      await this.save();
      this._onDidChangeNotes.fire();
    }
  }

  dispose(): void {
    this.watcher?.dispose();
    this._onDidChangeNotes.dispose();
  }
}
