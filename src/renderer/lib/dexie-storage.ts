import { createJSONStorage, type StateStorage } from 'zustand/middleware';
import { db } from './db';

/**
 * Dexie IndexedDB をバックエンドとする Zustand StateStorage アダプタ
 * createJSONStorage でラップして PersistStorage として使用する
 */
export function createDexieStorage<S>(strict = false) {
  function handleError(operation: string, name: string, error: unknown): void {
    if (strict) throw error;
    console.error(`[dexieStorage] ${operation} failed for key "${name}":`, error);
  }

  const storage: StateStorage<Promise<void>> = {
    async getItem(name) {
      try {
        const record = await db.settings.get(name);
        return record ? (record.value as string) : null;
      } catch (error) {
        handleError('getItem', name, error);
        return null;
      }
    },

    async setItem(name, value) {
      try {
        await db.settings.put({ key: name, value });
      } catch (error) {
        handleError('setItem', name, error);
      }
    },

    async removeItem(name) {
      try {
        await db.settings.delete(name);
      } catch (error) {
        handleError('removeItem', name, error);
      }
    },
  };

  return createJSONStorage<S>(() => storage)!;
}

export const dexieStorage = createDexieStorage<unknown>();
