import { describe, expect, it } from 'vitest';
import { backupWarnings } from './backupReadiness';

const synced = { online: true, lastSyncAt: 2, lastSuccessAt: 2, error: null };

describe('backupWarnings', () => {
  it('says nothing on a device that is up to date', () => {
    expect(backupWarnings(synced, 0)).toEqual([]);
  });
  it('warns about changes the server does not have', () => {
    expect(backupWarnings(synced, 1)[0]).toMatch(/^1 change on this device hasn't reached the server/);
    expect(backupWarnings(synced, 3)[0]).toMatch(/^3 changes on this device haven't/);
  });
  it('warns when the first download never finished', () => {
    expect(backupWarnings({ online: true }, 0)).toEqual([expect.stringMatching(/hasn't finished downloading/)]);
  });
  it('warns when offline, after a failed sync, and before the first check since opening', () => {
    expect(backupWarnings({ ...synced, online: false }, 0)[0]).toMatch(/offline/);
    expect(backupWarnings({ ...synced, error: 'x' }, 0)[0]).toMatch(/last sync didn't finish/);
    expect(backupWarnings({ online: true, lastSuccessAt: 2 }, 0)[0]).toMatch(/since the app was opened/);
  });
});
