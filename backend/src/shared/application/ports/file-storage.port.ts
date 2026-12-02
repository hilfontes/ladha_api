export interface StoredFile {
  content: Buffer;
  contentType: string;
}

/**
 * Armazenamento PRIVADO de ficheiros (fotografias, fichas assinadas). Os
 * ficheiros nunca são servidos directamente: passam sempre pela API.
 */
export interface IFileStorage {
  put(key: string, content: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<StoredFile | null>;
  delete(key: string): Promise<void>;
}

export const FILE_STORAGE = Symbol('IFileStorage');
