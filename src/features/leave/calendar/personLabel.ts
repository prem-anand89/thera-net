import type { LeaveRequest } from '@/domain/leave';

/** A person's name: from the roster, else the name read with their leave (someone no longer on the roster), else "Someone". */
export function personLabel(data: { people: readonly { key: string; label: string }[]; rows: readonly LeaveRequest[] }, key: string): string {
  const keyOf = (r: LeaveRequest) => (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`);
  return data.people.find((p) => p.key === key)?.label ?? data.rows.find((r) => keyOf(r) === key && r.personName)?.personName ?? 'Someone';
}
