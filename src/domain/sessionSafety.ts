/**
 * The concerns and actions offered by a session note's safety question. The strings are what the note stores and prints,
 * so a sign asked in two places (a home visit, the first weeks after surgery) is one string.
 */
export const FLARE_FLAG = 'Post-session soreness / flare';
export const RED_FLAG = 'Red flag / medical concern';
export const CALF_FLAG = 'Calf pain / swelling (DVT)';
const WOUND_FLAG = 'Wound concern';

const GENERAL_FLAGS = [FLARE_FLAG, 'New precaution', RED_FLAG] as const;
const HOME_FLAGS = [CALF_FLAG, WOUND_FLAG, 'Fall / near-fall', 'Home hazard'] as const;
const POST_OP_FLAGS = [CALF_FLAG, WOUND_FLAG, 'Fever or unwell', 'Knee getting stiffer', 'Locking or giving way'] as const;

export const CONTACTED_SURGEON = 'Contacted surgeon';
const ACTIONS = ['Monitored', 'Modified', 'Advised', 'Referred', 'Stopped'] as const;

/** Offered concerns, the post-op signs first; one already recorded stays in the list even when it is no longer offered. */
export function safetyFlagOptions(o: { home: boolean; postOp: boolean; recorded?: readonly string[] }): string[] {
  return [...new Set<string>([...(o.postOp ? POST_OP_FLAGS : []), ...GENERAL_FLAGS, ...(o.home ? HOME_FLAGS : []), ...(o.recorded ?? [])])];
}

export function safetyActionOptions(o: { postOp: boolean; recorded?: string }): string[] {
  return [...new Set<string>([...(o.postOp ? [CONTACTED_SURGEON] : []), ...ACTIONS, ...(o.recorded ? [o.recorded] : [])])];
}

/** Shown in rust: a medical concern rather than something to treat around. */
export const isMedicalFlag = (flag: string): boolean => flag === RED_FLAG || flag === CALF_FLAG;
