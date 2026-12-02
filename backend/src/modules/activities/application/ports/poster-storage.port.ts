/**
 * Cartazes das actividades: ficheiros PÚBLICOS (servidos em /uploads), ao
 * contrário dos comprovativos e fotografias (storage privado).
 */
export interface IPosterStorage {
  /** Grava e devolve o caminho relativo (ex.: `activities/<id>-<n>.jpg`). */
  save(
    activityId: string,
    content: Buffer,
    extension: 'jpg' | 'png',
  ): Promise<string>;
  delete(path: string): Promise<void>;
}

export const POSTER_STORAGE = Symbol('IPosterStorage');
