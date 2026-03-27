export interface Note {
  id: string;
  filePath: string;        // Workspace-relative (e.g., "src/main.ts")
  lineStart: number;       // 0-based
  lineEnd: number;         // 0-based
  selectedText: string;    // Anchor text for recovery after edits
  content: string;         // The note body
  createdAt: string;       // ISO 8601
  updatedAt: string;       // ISO 8601
}

export interface NotesFile {
  version: 1;
  notes: Note[];
}
