import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { DigestHistory } from './digest-history';

it('reloads the latest delivery date for each digest independently', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'reminder-digest-'));
  try {
    const history = new DigestHistory(directory);
    expect(await history.load()).toEqual({ today: undefined, week: undefined });
    await history.save('today', '2026-12-01');
    await history.save('week', '2026-12-01');
    await history.save('today', '2026-12-02');

    expect(await new DigestHistory(directory).load()).toEqual({ today: '2026-12-02', week: '2026-12-01' });
  } finally {
    await rm(directory, { recursive: true });
  }
});
