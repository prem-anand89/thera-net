import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { clinicStaffService, repos } from '@/services';
import {
  clashesWithActiveTherapist,
  STAFF_ROLE_KINDS,
  STAFF_ROLE_LABELS,
  type ClinicStaff,
  type StaffRoleKind,
} from '@/domain/clinicStaff';
import { PhoneField } from '@/components/PhoneField';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls, SheetDialog } from '@/components/ui';
import { askConfirm } from '@/lib/notify';
import { toFriendlyMessage } from '@/lib/errors';

export interface LinkableStaffMember {
  userId: string;
  label: string;
  role: string;
}

/**
 * The window that adds or edits one support-staff member (Practice Pro HR, server-only roster). Support staff never touch
 * `therapists`, the Schedule, online booking or seat caps. Only an admin may link a login; a manager keeps what is set.
 */
export function StaffEditSheet({
  editing,
  linkableMembers = [],
  onClose,
  onSaved,
}: {
  editing: ClinicStaff | 'new';
  /** Existing Front desk / non-treating Manager clinic logins that an Admin may link to a staff record. */
  linkableMembers?: LinkableStaffMember[];
  onClose: () => void;
  /** Called after a save or removal; `removed` is true when the person left the roster. */
  onSaved: (result: { removed: boolean }) => void;
}) {
  const clinic = useClinic();
  const { isAdmin } = usePermissions();
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const existing = editing === 'new' ? null : editing;

  const [name, setName] = useState(existing?.name ?? '');
  const [roleKind, setRoleKind] = useState<StaffRoleKind>(existing?.roleKind ?? 'housekeeping');
  const [phone, setPhone] = useState(existing?.phone ?? '');
  const [joinedDate, setJoinedDate] = useState(existing?.joinedDate ?? '');
  const [userId, setUserId] = useState(existing?.userId ?? '');
  const [active, setActive] = useState(existing?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const therapistClash = useMemo(() => clashesWithActiveTherapist(name, therapists ?? []), [name, therapists]);

  async function submit() {
    if (!name.trim()) {
      setFormError('Name is required.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await clinicStaffService.save(clinic.id, {
        id: existing?.id,
        name: name.trim(),
        roleKind,
        phone: phone.trim() || null,
        joinedDate: joinedDate.trim() || null,
        userId: isAdmin ? userId || null : existing?.userId ?? null,
        shiftSchedule: existing?.shiftSchedule ?? {},
        active,
      });
      onSaved({ removed: false });
    } catch (e) {
      setFormError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeCurrent() {
    if (!existing) return;
    const ok = await askConfirm({
      title: `Remove ${existing.name}?`,
      message: `${existing.name} will be removed from the support staff roster. Historical expenses keep their recorded name.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    setFormError(null);
    try {
      await clinicStaffService.remove(existing.id);
      onSaved({ removed: true });
    } catch (e) {
      setFormError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open={true}
      title={existing ? `Edit ${existing.name}` : 'Add support staff'}
      onClose={() => !busy && onClose()}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy} onClick={() => void submit()}>
            {busy ? 'Saving…' : 'Save staff'}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <Field label="Name" htmlFor="support-staff-name">
          <input
            id="support-staff-name"
            type="text"
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Ramesh, Meena"
            disabled={busy}
          />
        </Field>
        {therapistClash && (
          <p
            data-testid="staff-therapist-clash"
            className="rounded-lg border border-[var(--amber)]/40 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
          >
            {therapistClash.name} is an active therapist — therapists are paid in Numbers › Payouts and rostered above, so adding them here could count their salary twice on P&amp;L.
          </p>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Role" htmlFor="support-staff-role">
            <select
              id="support-staff-role"
              className={inputCls}
              value={roleKind}
              onChange={(e) => setRoleKind(e.target.value as StaffRoleKind)}
              disabled={busy}
            >
              {STAFF_ROLE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {STAFF_ROLE_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Joining date (optional)" htmlFor="support-staff-joined">
            <input
              id="support-staff-joined"
              type="date"
              className={inputCls}
              value={joinedDate}
              onChange={(e) => setJoinedDate(e.target.value)}
              disabled={busy}
            />
          </Field>
        </div>
        <Field label="Phone (optional)" htmlFor="support-staff-phone">
          <PhoneField id="support-staff-phone" value={phone} onChange={setPhone} disabled={busy} />
        </Field>
        {isAdmin && (linkableMembers.length > 0 || Boolean(userId)) && (
          <Field label="Linked clinic login (optional)" htmlFor="support-staff-login">
            <select
              id="support-staff-login"
              className={inputCls}
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              disabled={busy}
            >
              <option value="">No login (roster only)</option>
              {userId && !linkableMembers.some((m) => m.userId === userId) && (
                <option value={userId}>Previously linked login (inactive/removed)</option>
              )}
              {linkableMembers.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.label} ({m.role})
                </option>
              ))}
            </select>
          </Field>
        )}
        {existing && (
          <label className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              disabled={busy}
            />
            Active staff member
          </label>
        )}

        <ErrorNote message={formError} />

        {existing && (
          <div className="border-t border-[var(--border)] pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void removeCurrent()}
              className="text-xs font-medium text-[var(--rust)] hover:underline disabled:opacity-50"
            >
              Remove from support staff
            </button>
          </div>
        )}
      </div>
    </SheetDialog>
  );
}
