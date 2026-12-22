import { describe, expect, it } from 'vitest';
import { shouldShowPhoneAppHeader } from './phoneChrome';

describe('shouldShowPhoneAppHeader', () => {
  it('hides the app header on phones in note editors, which have their own back bar', () => {
    expect(shouldShowPhoneAppHeader('/patients/p1/notes/new')).toBe(false);
    expect(shouldShowPhoneAppHeader('/patients/p1/notes/new-session')).toBe(false);
    expect(shouldShowPhoneAppHeader('/patients/p1/notes/9a7b')).toBe(false);
    expect(shouldShowPhoneAppHeader('/visits/new')).toBe(false);
  });

  it('keeps it everywhere else, including the session batch and the patient profile', () => {
    expect(shouldShowPhoneAppHeader('/patients/p1/notes/session-batch')).toBe(true);
    expect(shouldShowPhoneAppHeader('/patients/p1')).toBe(true);
    expect(shouldShowPhoneAppHeader('/workspace')).toBe(true);
  });
});
