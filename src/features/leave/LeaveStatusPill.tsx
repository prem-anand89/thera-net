import { Pill } from '@/components/ui';
import { LEAVE_STATUS_LABELS, type LeaveStatus } from '@/domain/leave';

const TONE: Record<LeaveStatus, 'amber' | 'green' | 'rust' | 'slate'> = {
  pending: 'amber',
  approved: 'green',
  rejected: 'rust',
  withdrawn: 'slate',
  cancelled: 'slate',
};

export function LeaveStatusPill({ status }: { status: LeaveStatus }) {
  return <Pill tone={TONE[status]}>{LEAVE_STATUS_LABELS[status]}</Pill>;
}
