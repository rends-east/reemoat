import { createContext, useContext } from "react";

export interface FileAccess {
  relFor(absPath: string): string | null;
  spanTarget(span: string): string | null;
  download(rel: string, name: string): Promise<void>;
  downloadUpload(uploadId: string, name: string): Promise<void>;
  fetchUpload(uploadId: string): Promise<Blob>;
}

export const FileAccessContext = createContext<FileAccess | null>(null);

export function useFileAccess(): FileAccess | null {
  return useContext(FileAccessContext);
}
