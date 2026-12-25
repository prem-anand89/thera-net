/**
 * The concerns and actions offered by a session note's safety question. The strings are what the note stores and prints,
 * so a sign asked in two places (a home visit, the first weeks after surgery) is one string.
 */
export const FLARE_FLAG = 'Post-session soreness / flare';
export const RED_FLAG = 'Red flag / medical concern';
export const CALF_FLAG = 'Calf pain / swelling (DVT)';
const WOUND_FLAG = 'Wound concern';
const FEVER_FLAG = 'Fever or unwell';

const GENERAL_FLAGS = [FLARE_FLAG, 'New precaution', RED_FLAG] as const;
const HOME_FLAGS = [CALF_FLAG, WOUND_FLAG, 'Fall / near-fall', 'Home hazard'] as const;
const POST_OP_FLAGS = [CALF_FLAG, WOUND_FLAG, FEVER_FLAG, 'Knee getting stiffer', 'Locking or giving way'] as const;

export const CONTACTED_SURGEON = 'Contacted surgeon';
const ACTIONS = ['Monitored', 'Modified', 'Advised', 'Referred', 'Stopped'] as const;

/** Offered concerns, the post-op signs first; one already recorded stays in the list even when it is no longer offered. */
export function safetyFlagOptions(o: { home: boolean; postOp: boolean; recorded?: readonly string[] }): string[] {
  return [...new Set<string>([...(o.postOp ? POST_OP_FLAGS : []), ...GENERAL_FLAGS, ...(o.home ? HOME_FLAGS : []), ...(o.recorded ?? [])])];
}

export function safetyActionOptions(o: { postOp: boolean; recorded?: string }): string[] {
  return [...new Set<string>([...(o.postOp ? [CONTACTED_SURGEON] : []), ...ACTIONS, ...(o.recorded ? [o.recorded] : [])])];
}

/** What to do about the concerns ticked (owner, 2026-12-25): shown under them, never a block. */
export function safetyAdvice(flags: readonly string[], postOp: boolean): string[] {
  return [
    ...(flags.includes(CALF_FLAG) ? ['Possible clot. Arrange a medical review today.'] : []),
    // Only in the weeks after surgery: a wound at an ordinary home visit has no surgical team behind it.
    ...(postOp && (flags.includes(WOUND_FLAG) || flags.includes(FEVER_FLAG)) ? ['Contact the surgical team today.'] : []),
  ];
}

/** Shown in rust: a medical concern rather than something to treat around. */
export const isMedicalFlag = (flag: string): boolean => flag === RED_FLAG || flag === CALF_FLAG;
