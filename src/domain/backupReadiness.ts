import type { SyncStatus } from '@/sync/status';

/**
 * Why a backup taken on this device now might not be the whole clinic, in plain words. The file is made from what this
 * device holds. Empty = nothing to warn about.
 */
export function backupWarnings(status: SyncStatus, unsynced: number): string[] {
  const warnings: string[] = [];
  if (status.lastSuccessAt == null && status.lastSyncAt == null) {
    warnings.push("This device hasn't finished downloading the clinic's records, so the file would be missing some.");
  }
  if (status.online === false) {
    warnings.push("You're offline. Anything added on other devices since the last sync won't be in the file.");
  } else if (status.error) {
    warnings.push("The last sync didn't finish. Recent changes from other devices may not be in the file.");
  } else if (status.lastSyncAt == null && status.lastSuccessAt != null) {
    warnings.push("This device hasn't checked for new changes since the app was opened.");
  }
  if (unsynced > 0) {
    warnings.push(
      `${unsynced} ${unsynced === 1 ? "change on this device hasn't" : "changes on this device haven't"} reached the server yet. ${unsynced === 1 ? 'It' : 'They'} will be in the file, but other devices can't see ${unsynced === 1 ? 'it' : 'them'}.`
    );
  }
  return warnings;
}
