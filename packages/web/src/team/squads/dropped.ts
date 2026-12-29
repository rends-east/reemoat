/** What a drop holds: one file as it is, or a folder's files under their paths in it. */
export interface Dropped {
  path: string;
  file: File;
}

const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((done, fail) => entry.file(done, fail));
const batch = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> => new Promise((done, fail) => reader.readEntries(done, fail));

async function walk(entry: FileSystemEntry, out: Dropped[], most: number): Promise<void> {
  if (out.length > most) return;
  if (entry.isFile) {
    out.push({ path: entry.fullPath, file: await fileOf(entry as FileSystemFileEntry) });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // A folder is given in batches until one comes empty.
  for (let found = await batch(reader); found.length > 0; found = await batch(reader)) for (const each of found) await walk(each, out, most);
}

/** Read the entries before the first await: the transfer is emptied when the drop's handler returns. */
export function droppedFiles(transfer: DataTransfer, most: number): { folder: Promise<Dropped[]> } | { file: File } | null {
  const entry = transfer.items[0]?.webkitGetAsEntry() ?? null;
  if (entry?.isDirectory === true) {
    const out: Dropped[] = [];
    return { folder: walk(entry, out, most).then(() => out) };
  }
  const file = transfer.files[0];
  return file === undefined ? null : { file };
}
