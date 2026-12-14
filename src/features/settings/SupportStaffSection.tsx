import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { clinicStaffService, repos } from '@/services';
import {
  clashesWithActiveTherapist,
  STAFF_ROLE_KINDS,
  STAFF_ROLE_LABELS,
  staffRoleLabel,
  type ClinicStaff,
  type StaffRoleKind,
} from '@/domain/clinicStaff';
import { formatDateDMY } from '@/domain/fiscalYear';
import { PhoneField } from '@/components/PhoneField';
import {
  btnPrimary,
  btnSecondary,
  ErrorNote,
  Field,
  InfoTip,
  inputCls,
  pillSmNeutral,
  SectionCard,
  SheetDialog,
} from '@/components/ui';
import { askConfirm } from '@/lib/notify';
import { toFriendlyMessage } from '@/lib/errors';

export interface LinkableStaffMember {
  userId: string;
  label: string;
  role: string;
}

/**
 * Non-clinical support & operations staff roster (Clinic+ HR, server-only).
 * Lives inside Settings → Team → Team members; never touches `therapists`, Schedule,
 * online booking, or clinical seat caps.
 */
export function SupportStaffSection({
  linkableMembers = [],
}: {
  /** Existing Front desk / non-treating Manager clinic logins that an Admin may link to a staff record. */
  linkableMembers?: LinkableStaffMember[];
}) {
  const clinic = useClinic();
  const { isAdmin, canManageHr } = usePermissions();
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);

  const [staff, setStaff] = useState<ClinicStaff[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ClinicStaff | 'new' | null>(null);

  const [name, setName] = useState('');
  const [roleKind, setRoleKind] = useState<StaffRoleKind>('housekeeping');
  const [phone, setPhone] = useState('');
  const [joinedDate, setJoinedDate] = useState('');
  const [userId, setUserId] = useState('');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!canManageHr || !clinicStaffService?.list) return;
    setLoadError(null);
    try {
      const list = await clinicStaffService.list(clinic.id);
      setStaff(list);
    } catch (e) {
      setLoadError(toFriendlyMessage(e));
    }
  }, [canManageHr, clinic.id]);

  useEffect(() => {
    if (!canManageHr) return;
    void reload();
  }, [canManageHr, reload]);

  const therapistClash = useMemo(
    () => clashesWithActiveTherapist(name, therapists ?? []),
    [name, therapists]
  );

  if (!canManageHr) return null;

  function openNew() {
    setEditing('new');
    setName('');
    setRoleKind('housekeeping');
    setPhone('');
    setJoinedDate('');
    setUserId('');
    setActive(true);
    setFormError(null);
  }

  function openEdit(s: ClinicStaff) {
    setEditing(s);
    setName(s.name);
    setRoleKind(s.roleKind);
    setPhone(s.phone ?? '');
    setJoinedDate(s.joinedDate ?? '');
    setUserId(s.userId ?? '');
    setActive(s.active);
    setFormError(null);
  }

  async function submit() {
    if (!name.trim()) {
      setFormError('Name is required.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const isEdit = editing && editing !== 'new';
      await clinicStaffService.save(clinic.id, {
        id: isEdit ? editing.id : undefined,
        name: name.trim(),
        roleKind,
        phone: phone.trim() || null,
        joinedDate: joinedDate.trim() || null,
        userId: isAdmin ? userId || null : isEdit ? editing.userId : null,
        shiftSchedule: isEdit ? editing.shiftSchedule : {},
        active,
      });
      setEditing(null);
      await reload();
    } catch (e) {
      setFormError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeCurrent() {
    if (!editing || editing === 'new') return;
    const ok = await askConfirm({
      title: `Remove ${editing.name}?`,
      message: `${editing.name} will be removed from the support staff roster. Historical expenses keep their recorded name.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    setFormError(null);
    try {
      await clinicStaffService.remove(editing.id);
      setEditing(null);
      await reload();
    } catch (e) {
      setFormError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const activeStaff = (staff ?? []).filter((s) => s.active);
  const inactiveStaff = (staff ?? []).filter((s) => !s.active);

  return (
    <div className="mt-4" data-testid="support-staff-section">
      <SectionCard
        id="settings-card-team-support-staff"
        title="Support & operations staff"
        badge={
          <InfoTip
            align="left"
            text="Non-treating staff such as front desk, operations managers, housekeeping and attendants. They never appear on the clinical schedule or count toward therapist seat limits."
          />
        }
        action={
          <button type="button" className={`${btnPrimary} min-h-9 px-3 text-xs sm:text-sm`} onClick={openNew}>
            + Add support staff
          </button>
        }
      >
        <ErrorNote message={loadError} />

        {staff === null && !loadError ? (
          <p className="py-3 text-xs text-[var(--muted)]">Loading…</p>
        ) : activeStaff.length === 0 && inactiveStaff.length === 0 ? (
          <p className="py-2 text-xs text-[var(--muted)]">
            No support staff added yet. Add receptionists, housekeeping or attendants here to manage their shifts and recurring salaries.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {[...activeStaff, ...inactiveStaff].map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-sm font-medium ${s.active ? 'text-[var(--ink)]' : 'text-[var(--muted)] line-through'}`}>
                      {s.name}
                    </span>
                    <span className="rounded-full bg-[var(--paper)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                      {staffRoleLabel(s.roleKind)}
                    </span>
                    {!s.active && (
                      <span className="rounded-full bg-[var(--amber-light)] px-2 py-0.5 text-[11px] font-medium text-[var(--amber-strong)]">
                        Inactive
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--muted)]">
                    {[
                      s.phone || null,
                      s.joinedDate ? `Joined ${formatDateDMY(s.joinedDate)}` : null,
                      s.userId ? 'Linked login' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'No phone or joining date set'}
                  </div>
                </div>
                <button type="button" className={pillSmNeutral} onClick={() => openEdit(s)}>
                  Edit
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {editing !== null && (
        <SheetDialog
          open={true}
          title={editing === 'new' ? 'Add support staff' : `Edit ${editing.name}`}
          onClose={() => !busy && setEditing(null)}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => setEditing(null)}>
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
            {editing !== 'new' && (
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

            {editing !== 'new' && (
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
      )}
    </div>
  );
}
