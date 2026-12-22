import { bookingService } from './bookingService';

type StartWalkInInput = Parameters<typeof bookingService.startWalkIn>[0];

const NOT_SAVED_YET = /not saved yet/i;

/**
 * Starts a walk-in for a patient that may have been created a moment ago on this device. The patient reaches the
 * server through the sync queue, while `start_walk_in` is an immediate server call, so first push what is waiting
 * (online only), then call; if the server still says the patient is not saved yet, wait and try again a few times.
 * A repeat call is safe: the server returns the walk-in already waiting for the same person today.
 */
export async function startWalkInSynced(
  input: StartWalkInInput,
  options: { attempts?: number; waitMs?: number } = {}
): Promise<string> {
  const attempts = options.attempts ?? 4;
  const waitMs = options.waitMs ?? 1500;
  if (input.patientId) {
    await import('@/sync/engine').then(({ syncEngine }) => syncEngine.sync()).catch(() => undefined);
  }
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await bookingService.startWalkIn(input);
    } catch (e) {
      lastError = e;
      if (!(e instanceof Error) || !NOT_SAVED_YET.test(e.message) || i === attempts - 1) throw e;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}
