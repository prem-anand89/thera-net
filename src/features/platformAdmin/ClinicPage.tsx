import { useCallback, useEffect, useState } from 'react';
import { btnPrimary, btnSecondary, chipSelect, chipSelectChevron, ConfirmDialog, ErrorNote, inputCls, LoadingRows, pillSmAccent, pillSmNeutral, SectionCard } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { PlanTier } from '@/domain/types';
import { platformAdminService, type AdminClinic, type AdminClinicDetail, type BillingMark } from '@/services/platformAdminService';
import { ChangePlanDialog } from './ChangePlanDialog';
import { overLimits } from './clinicStage';
import { ago, StagePill } from './ClinicList';
import { emailLink, readyMessage, whatsAppLink } from './messages';

const USED: [key: string, one: string, many: string][] = [
  ['patients', 'patient', 'patients'], ['visits', 'visit', 'visits'], ['consultation_notes', 'note', 'notes'], ['invoices', 'bill', 'bills'], ['payments', 'payment', 'payments'],
  ['appointments', 'appointment', 'appointments'], ['enquiries', 'enquiry', 'enquiries'], ['homePrograms', 'home program', 'home programs'],
  ['admissions', 'inpatient stay', 'inpatient stays'], ['leave', 'leave request', 'leave requests'], ['attendance', 'attendance entry', 'attendance entries'],
];
const MARKS: Record<BillingMark, string> = { normal: 'Pays, or may pay', free: 'Free by choice', test: 'Test clinic' };
const planName = (t: unknown) => PLAN_TIER_LABELS[t as PlanTier] ?? String(t ?? 'none');

function historyLine(h: AdminClinicDetail['history'][number]): string {
  const d = h.details ?? {};
  switch (h.action) {
    case 'plan': return h.from ? `Plan changed from ${planName(h.from)} to ${planName(h.to)}` : `Started on ${planName(h.to)}`;
    case 'plan_later': return `Planned: ${planName(d.to)} on ${formatDateDMY(String(d.on))}`;
    case 'plan_later_cancelled': return 'Planned change cancelled';
    case 'plan_later_dropped': return `Planned change to ${planName(d.to)} dropped: the plan had changed by then`;
    case 'flags': return `Marked: ${MARKS[d.mark as BillingMark] ?? ''}`;
    case 'request_closed': return 'Plan request closed';
    case 'note': return 'Note';
    default: return h.action;
  }
}

const Fact = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div className="min-w-0">
    <dt className="text-xs text-[var(--muted)]">{label}</dt>
    <dd className="text-sm font-semibold break-words text-[var(--ink)]">{value}</dd>
    {sub && <dd className="text-xs text-[var(--muted)]">{sub}</dd>}
  </div>
);
const of = (used: number, max: number | null) => (max === null ? `${used}` : `${used} of ${max}`);

export function ClinicPage({ clinic: c, now, onBack, onChanged }: { clinic: AdminClinic; now: number; onBack: () => void; onChanged: () => Promise<void> }) {
  const [detail, setDetail] = useState<AdminClinicDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      setDetail(await platformAdminService.clinic(c.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [c.id]);
  useEffect(() => void load(), [load]);

  async function act(run: () => Promise<void>): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await run();
      await Promise.all([load(), onChanged()]);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const message = readyMessage(c, window.location.origin, now);
  const whatsapp = whatsAppLink(c, message.text);
  const email = emailLink(c.contactEmail, message.subject, message.text);
  const over = overLimits(c);
  const used = USED.filter(([key]) => (detail?.used[key] ?? 0) > 0);
  const contact = detail?.admins.find((a) => a.contact)?.userId ?? null;

  return (
    <div className="space-y-4">
      <button type="button" className={pillSmNeutral} onClick={onBack}>
        ← All clinics
      </button>
      <header className="space-y-1">
        <h1 className="font-display text-xl font-semibold text-[var(--ink)]">{c.name}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
          <StagePill clinic={c} now={now} />
          <span>
            {PLAN_TIER_LABELS[c.tier]}
            {c.mark !== 'normal' && ` · ${MARKS[c.mark]}`}
            {c.status !== 'active' && ' · Locked'}
          </span>
        </p>
      </header>

      {!changing && <ErrorNote message={error} />}
      {c.requests.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--amber)] bg-[var(--amber-light)] px-4 py-3 text-sm text-[var(--amber-strong)]">
          <p>
            <span className="font-semibold">Asked for {PLAN_TIER_LABELS[r.tier]}</span>
            {r.billing && `, ${r.billing}`}, {ago(r.createdAt, now)}
          </p>
          <span className="flex gap-2">
            <a href={`/pay/${r.id}`} target="_blank" rel="noopener noreferrer" className={pillSmAccent}>
              Payment page
            </a>
            <button type="button" className={pillSmNeutral} disabled={busy} onClick={() => setClosing(r.id)}>
              Close request
            </button>
          </span>
        </div>
      ))}
      {c.planned && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]">
          <p>
            Moves to <span className="font-semibold">{PLAN_TIER_LABELS[c.planned.tier]}</span> on {formatDateDMY(c.planned.on)}
          </p>
          <button type="button" className={pillSmNeutral} disabled={busy} onClick={() => void act(() => platformAdminService.cancelPlannedChange(c.id))}>
            Cancel this change
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {whatsapp ? (
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={`${btnPrimary} inline-flex items-center justify-center`}>
            WhatsApp
          </a>
        ) : null}
        {email ? (
          <a href={email} className={`${whatsapp ? btnSecondary : btnPrimary} inline-flex items-center justify-center`}>
            Email
          </a>
        ) : null}
        <button type="button" className={btnSecondary} disabled={busy || !detail} onClick={() => setChanging(true)}>
          Change plan
        </button>
      </div>
      {!whatsapp && <p className="text-xs text-[var(--muted)]">No phone number saved{email ? ', so email only.' : ' and no confirmed email.'}</p>}

      <SectionCard title="Clinic">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          <Fact label="Joined" value={c.joinedAt ? formatDateDMY(c.joinedAt.slice(0, 10)) : 'Not known'} />
          <Fact label="Last opened by someone" value={ago(c.lastActiveAt, now)} />
          <Fact label="Last visit saved" value={ago(c.lastVisitSavedAt, now)} />
          <Fact label="Patients" value={`${c.patients}`} />
          <Fact label="Visits this month" value={of(c.visitsThisMonth, c.visitCap)} sub={`${c.visits} in all`} />
          <Fact label="Therapists" value={of(c.therapists, c.maxTherapists)} />
          <Fact label="Front desk logins" value={of(c.frontDesk, c.maxFrontDesk)} />
          <Fact label="Other logins" value={of(c.otherLogins, c.maxOtherLogins)} sub={c.waitingInvites ? `${c.waitingInvites} never signed in` : undefined} />
          <Fact label="Paid until" value={c.paidUntil ? formatDateDMY(c.paidUntil) : 'No payment recorded'} />
        </dl>
        {over.length > 0 && <p className="mt-3 text-sm font-medium text-[var(--amber-strong)]">Over the limit: {over.join(', ')}</p>}
      </SectionCard>

      <SectionCard title="Last 30 days" subtitle="How many were added">
        {!detail ? (
          <LoadingRows rows={2} />
        ) : used.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Nothing added.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {used.map(([key, one, many]) => (
              <li key={key} className="rounded-xl bg-[var(--paper)] px-3 py-2 text-sm text-[var(--muted)]">
                <span className="font-num font-semibold text-[var(--ink)]">{detail.used[key]}</span> {detail.used[key] === 1 ? one : many}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="For you" subtitle="The clinic never sees this">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select aria-label="Kind of clinic" className={chipSelect} style={chipSelectChevron} value={c.mark} disabled={busy || !detail}
              onChange={(e) => void act(() => platformAdminService.setFlags(c.id, e.target.value as BillingMark, contact))}>
              {(Object.keys(MARKS) as BillingMark[]).map((m) => (
                <option key={m} value={m}>{MARKS[m]}</option>
              ))}
            </select>
            {detail && detail.admins.length > 0 && (
              <select aria-label="Who to write to" className={chipSelect} style={chipSelectChevron} value={contact ?? ''} disabled={busy}
                onChange={(e) => void act(() => platformAdminService.setFlags(c.id, c.mark, e.target.value))}>
                {detail.admins.map((a) => (
                  <option key={a.userId} value={a.userId}>Write to {a.name ?? a.email}</option>
                ))}
              </select>
            )}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => platformAdminService.addNote(c.id, note)).then((ok) => ok && setNote(''));
            }}
          >
            <input type="text" aria-label="Note" placeholder="Add a note" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="submit" className={`${btnSecondary} shrink-0`} disabled={busy || !note.trim()}>
              Add
            </button>
          </form>
          {detail && (
            <ul className="divide-y divide-[var(--border)] text-sm">
              {detail.history.map((h, i) => (
                <li key={`${h.at}${i}`} className="flex justify-between gap-3 py-2">
                  <span className="min-w-0 break-words text-[var(--ink)]">{h.action === 'note' ? h.note : `${historyLine(h)}${h.note ? `: ${h.note}` : ''}`}</span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">{formatDateDMY(h.at.slice(0, 10))}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>

      {changing && detail && (
        <ChangePlanDialog
          clinic={c}
          used={detail.used}
          busy={busy}
          error={error}
          onClose={() => {
            setChanging(false);
            setError(null);
          }}
          onChange={(tier, on, why) => void act(() => platformAdminService.changePlan(c.id, tier, on, why)).then((ok) => ok && setChanging(false))}
        />
      )}
      <ConfirmDialog
        open={closing !== null}
        title="Close this request?"
        message="Its payment page stops working. The clinic can ask again."
        confirmLabel="Close request"
        onCancel={() => setClosing(null)}
        onConfirm={() => {
          const id = closing!;
          setClosing(null);
          void act(() => platformAdminService.closeRequest(id, ''));
        }}
      />
    </div>
  );
}
