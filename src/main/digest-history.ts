import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DigestDates, DigestType } from './scheduler';

export class DigestHistory {
  constructor(private readonly directory: string) {}

  async load(): Promise<DigestDates> {
    const [today, week] = await Promise.all([this.read('today'), this.read('week')]);
    return { today, week };
  }

  async save(type: DigestType, date: string): Promise<void> {
    const file = this.fileFor(type);
    await writeFile(`${file}.tmp`, date, 'utf8');
    await rename(`${file}.tmp`, file);
  }

  private async read(type: DigestType): Promise<string | undefined> {
    try {
      const date = await readFile(this.fileFor(type), 'utf8');
      return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('[DigestHistory] Could not read delivery date:', error);
      }
      return undefined;
    }
  }

  private fileFor(type: DigestType): string {
    return join(this.directory, `digest-${type}.date`);
  }
}
