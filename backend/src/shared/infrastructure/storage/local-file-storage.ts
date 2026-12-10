import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, join, resolve, sep } from 'node:path';
import { EnvironmentVariables } from '@/config/env.validation';
import {
  IFileStorage,
  StoredFile,
} from '@/shared/application/ports/file-storage.port';

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
};

/**
 * Ficheiros privados num directório local fora da pasta pública (`uploads`).
 * Em produção pode ser trocado por S3/MinIO sem alterar os use cases.
 */
@Injectable()
export class LocalFileStorage implements IFileStorage {
  private readonly root: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    const dir = config.get('STORAGE_DIR', { infer: true });
    this.root = isAbsolute(dir) ? dir : resolve(process.cwd(), dir);
  }

  async put(key: string, content: Buffer, _contentType: string): Promise<void> {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }

  async get(key: string): Promise<StoredFile | null> {
    try {
      const content = await readFile(this.pathFor(key));
      return {
        content,
        contentType:
          CONTENT_TYPES[extname(key).toLowerCase()] ??
          'application/octet-stream',
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  /** Impede chaves que saiam do directório raiz (path traversal). */
  private pathFor(key: string): string {
    const path = resolve(join(this.root, key));
    if (!path.startsWith(this.root + sep)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    return path;
  }
}
