import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { IPosterStorage } from '../../application/ports/poster-storage.port';

/** Pasta servida pelo ServeStaticModule em /uploads (ver AppModule). */
const PUBLIC_ROOT = resolve(process.cwd(), 'uploads');

@Injectable()
export class PublicPosterStorage implements IPosterStorage {
  async save(
    activityId: string,
    content: Buffer,
    extension: 'jpg' | 'png',
  ): Promise<string> {
    const key = `activities/${activityId}-${randomUUID().slice(0, 8)}.${extension}`;
    const path = this.pathFor(key);
    await mkdir(join(PUBLIC_ROOT, 'activities'), { recursive: true });
    await writeFile(path, content);
    return key;
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  private pathFor(key: string): string {
    const path = resolve(PUBLIC_ROOT, key);
    if (!path.startsWith(PUBLIC_ROOT + sep)) {
      throw new Error(`Invalid poster key: ${key}`);
    }
    return path;
  }
}
