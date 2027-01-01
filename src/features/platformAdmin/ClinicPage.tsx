import { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart } from '@/components/BarChart';
import { SERIES_COLORS } from '@/components/chartColors';
import { btnPrimary, btnSecondary, ConfirmDialog, ErrorNote, inputCls, KebabMenu, LoadingRows, menuItem, Pill, pillSmAccent, pillSmNeutral, SectionCard, segBtn, segGroup, SheetDialog } from '@/components/ui';
import { formatDateDM, formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { toLocalDateStr } from '@/domain/schedule';
import type { PlanTier } from '@/domain/types';
import { platformAdminService, type AdminClinic, type AdminClinicDetail, type BillingMark, type ClinicMoney, type ClinicPerson, type PaymentCheck } from '@/services/platformAdminService';
import { ClinicPayments } from './ClinicPayments';
import { PaymentChecks } from './PaymentChecks';
import { ClinicPeople } from './ClinicPeople';
import { DeleteClinic } from './DeleteClinic';
import { ChangePlanDialog } from './ChangePlanDialog';
import { ago, dayHasCome, dayOf, overLimits } from './clinicStage';
import { card, Initials, planEnds, StagePill, upperFirst, UsageBar } from './ClinicList';
import { contactLine, lastContact } from './followUps';
import { readyMessage, whatsAppLink } from './messages';
import { SendEmail } from './SendEmail';

const USED: [key: string, one: string, many: string][] = [
  ['patients', 'patient', 'patients'], ['visits', 'visit', 'visits'], ['consultation_notes', 'note', 'notes'], ['invoices', 'bill', 'bills'], ['payments', 'payment', 'payments'],
  ['appointments', 'appointment', 'appointments'], ['enquiries', 'enquiry', 'enquiries'], ['homePrograms', 'home program', 'home programs'],
  ['admissions', 'inpatient stay', 'inpatient stays'], ['leave', 'leave request', 'leave requests'], ['attendance', 'attendance entry', 'attendance entries'],
];
const MARKS: Record<BillingMark, string> = { normal: 'Standard', free: 'Complimentary', test: 'Test clinic' };
const planName = (t: unknown) => PLAN_TIER_LABELS[t as PlanTier] ?? String(t ?? 'none');

/** What became of an email, as `admin_clinic` says it. */
const EMAIL_STATE: Record<string, string> = {
  waiting: 'Email being sent', failing: 'Email not sent yet, being tried again', sent: 'Email sent', delivered: 'Email delivered', opened: 'Email opened',
  delayed: 'Email delayed by their mail provider', bounced: 'Email not delivered, it bounced', blocked: 'Email not delivered, it was blocked', spam: 'Email marked as spam',
};
/** Worth another way of reaching them. */
const EMAIL_TROUBLE = ['failing', 'delayed', 'bounced', 'blocked', 'spam'];
const isWaiting = (h: AdminClinicDetail['history'][number]) => h.action === 'message' && h.details?.state === 'waiting';

function historyLine(h: AdminClinicDetail['history'][number]): string {
  const d = h.details ?? {};
  switch (h.action) {
    case 'plan': return h.from ? `Plan changed from ${planName(h.from)} to ${planName(h.to)}` : `Started on ${planName(h.to)}`;
    case 'plan_later': return `Scheduled: ${planName(d.to)} on ${formatDateDMY(String(d.on))}`;
    case 'plan_later_cancelled': return 'Scheduled change cancelled';
    case 'plan_later_dropped': return `Scheduled change to ${planName(d.to)} not applied: the plan had already changed`;
    case 'flags': return `Account type: ${MARKS[d.mark as BillingMark] ?? ''}`;
    case 'payment': return `Payment recorded: ${formatAmount(Number(d.amountPaise ?? 0))}, ${planName(d.tier)}`;
    case 'said_paid': return `Clinic says it has paid ${formatAmount(Number(d.amountPaise ?? 0))} for ${planName(d.tier)}`;
    case 'payment_not_received': return `Payment not received: ${formatAmount(Number(d.amountPaise ?? 0))}`;
    case 'payment_undone': return `Payment undone: ${formatAmount(Number(d.amountPaise ?? 0))}`;
    case 'renewal_reminder': return `Renewal reminder emailed, ${d.days === 1 ? '1 day' : '7 days'} before ${formatDateDMY(String(d.until))}`;
    case 'price_notice': return `Price notice: ${formatAmount(Number(d.oldPaise ?? 0))} to ${formatAmount(Number(d.newPaise ?? 0))}`;
    case 'request_closed': return 'Plan request closed';
    case 'contact': return `Main contact: ${String(d.name ?? '')}`;
    case 'message': return `${EMAIL_STATE[String(d.state)] ?? 'Email sent'}: ${String(d.subject ?? '')}`;
    case 'empty_warning': return `Warned that it may be deleted after ${formatDateDMY(String(d.deleteFrom))}`;
    case 'archived': return 'Archived';
    case 'unarchived': return 'Brought back from the archive';
    case 'whatsapp': return 'WhatsApp opened';
    case 'note': return 'Note';
    default: return h.action;
  }
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="min-w-0">
    <dt className="text-xs text-[var(--muted)]">{label}</dt>
    <dd className="text-sm font-semibold break-words text-[var(--ink)]">{value}</dd>
  </div>
);
const Limit = ({ label, used, max, sub, warnAt = max === null ? null : max + 1 }: { label: string; used: number; max: number | null; sub?: string; warnAt?: number | null }) => (
  <div className="min-w-0">
    <dt className="text-xs text-[var(--muted)]">{label}</dt>
    <dd className="text-sm font-semibold text-[var(--ink)]">
      {max === 0 && used === 0 ? <span className="font-normal text-[var(--muted)]">Not in this plan</span> : <>{used} <span className="font-normal text-[var(--muted)]">{max === null ? 'no limit' : `of ${max}`}</span></>}
      <UsageBar used={used} max={max} warn={warnAt !== null && used >= warnAt} />
    </dd>
    {sub && <dd className="mt-1 text-xs text-[var(--muted)]">{sub}</dd>}
  </div>
);

const Quiet = ({ line, button, busy, onClick }: { line: string; button?: string; busy?: boolean; onClick?: () => void }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]">
    <p className="min-w-0">{line}</p>
    {button && (
      <button type="button" className={pillSmNeutral} disabled={busy} onClick={onClick}>
        {button}
      </button>
    )}
  </div>
);

/** The admin's three parts of a clinic. */
type Part = 'overview' | 'plan' | 'history';
const PARTS: [Part, string][] = [['overview', 'Overview'], ['plan', 'Plan and payments'], ['history', 'History']];
/** With this many visits a clinic has started. */
const STARTED_VISITS = 5;

/** How far a new clinic has come, and where it stopped. */
function GettingStarted({ clinic: c, onEmail }: { clinic: AdminClinic; onEmail?: () => void }) {
  const steps: [string, boolean][] = [['Add services', c.services > 0], ['Add a patient', c.patients > 0], ['Log a visit', c.visits > 0], [`Log ${STARTED_VISITS} visits`, c.visits >= STARTED_VISITS]];
  const done = steps.filter(([, ok]) => ok).length;
  const next = steps.findIndex(([, ok]) => !ok);
  return (
    <SectionCard
      title="Getting started"
      badge={<Pill tone={done > 2 ? 'green' : 'amber'}>{done} of {steps.length}</Pill>}
      action={
        onEmail && (
          <button type="button" className={`${pillSmAccent} ml-auto`} onClick={onEmail}>
            Email the next step
          </button>
        )
      }
    >
      <ol className="grid grid-cols-2 gap-3 tab:grid-cols-4">
        {steps.map(([label, ok], i) => (
          <li key={label} className={`border-t-4 pt-2 text-sm ${ok ? 'border-[var(--teal)] text-[var(--ink)]' : i === next ? 'border-[var(--amber)] font-semibold text-[var(--ink)]' : 'border-[var(--slate-light)] text-[var(--muted)]'}`}>
            {label}
            <span className="block text-xs font-normal text-[var(--muted)]">{ok ? '✓ Done' : i === next ? 'Stopped here' : 'Not yet'}</span>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}

function History({ rows }: { rows: AdminClinicDetail['history'] }) {
  return (
    <ul className="divide-y divide-[var(--border)] text-sm">
      {rows.map((h, i) => (
        <li key={`${h.at}${i}`} className="flex justify-between gap-3 py-2">
          <span className={`min-w-0 break-words ${h.action === 'message' && EMAIL_TROUBLE.includes(String(h.details?.state)) ? 'font-medium text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>
            {h.action === 'note' ? h.note : `${historyLine(h)}${h.note && h.action !== 'payment_not_received' ? `: ${h.note}` : ''}`}
          </span>
          <span className="shrink-0 text-xs text-[var(--muted)]">{formatDateDMY(dayOf(h.at))}</span>
        </li>
      ))}
    </ul>
  );
}

/** One of a few, saved only when it has changed. */
function Choose({ title, options, value, now, help, onPick, onClose, onSave }: { title: string; options: [string, string][]; value: string; now: string | null; help: string; onPick: (v: string) => void; onClose: () => void; onSave: () => void }) {
  return (
    <SheetDialog
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={value === now} onClick={onSave}>
            Save
          </button>
        </>
      }
    >
      <fieldset>
        <legend className="sr-only">{title}</legend>
        {options.map(([v, label]) => (
          <label key={v} className="flex min-h-11 items-center gap-3 text-sm text-[var(--ink)]">
            <input type="radio" name="choose" checked={value === v} onChange={() => onPick(v)} />
            <span className="min-w-0 break-words">{label}</span>
          </label>
        ))}
      </fieldset>
      <p className="mt-2 text-xs text-[var(--muted)]">{help}</p>
    </SheetDialog>
  );
}

export function ClinicPage({ clinic: c, checks, now, onBack, onChanged, onSpoke, onLater }: { clinic: AdminClinic; checks: PaymentCheck[]; now: number; onBack: () => void; onChanged: () => Promise<void>; onSpoke: (c: AdminClinic, text: string) => Promise<void>; onLater: (c: AdminClinic) => void }) {
  const [part, setPart] = useState<Part>('overview');
  const [deleting, setDeleting] = useState(false);
  const [detail, setDetail] = useState<AdminClinicDetail | null>(null);
  const [money, setMoney] = useState<ClinicMoney | null>(null);
  const [people, setPeople] = useState<ClinicPerson[] | null>(null);
  const [weeks, setWeeks] = useState<{ from: string; visits: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);
  const [warning, setWarning] = useState(false);
  /** The account type picked in its dialog; null when that is closed. */
  const [marking, setMarking] = useState<BillingMark | null>(null);
  /** The same for the main contact. */
  const [picking, setPicking] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const [d, p, m, w] = await Promise.all([platformAdminService.clinic(c.id), platformAdminService.clinicPeople(c.id), platformAdminService.clinicMoney(c.id), platformAdminService.clinicWeeks(c.id)]);
      setDetail(d);
      setPeople(p);
      setMoney(m);
      setWeeks(w);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [c.id]);
  useEffect(() => void load(), [load]);
  // An email goes out a few seconds after Send: look again until it has, a few times at most.
  const looks = useRef(0);
  useEffect(() => {
    if (!detail?.history.some(isWaiting)) looks.current = 0;
    else if (looks.current < 5) {
      const timer = setTimeout(() => {
        looks.current += 1;
        void load();
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [detail, load]);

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

  const message = readyMessage(c, window.location.origin, now, money?.renewal?.pricePaise ? Math.max(money.renewal.pricePaise - money.renewal.creditPaise, 0) : null, money?.payLink ?? null);
  const whatsapp = whatsAppLink(c, message.text);
  const email = c.contactEmail;
  const over = overLimits(c);
  const used = USED.filter(([key]) => (detail?.used[key] ?? 0) > 0);
  const contact = detail?.admins.find((a) => a.contact)?.userId ?? null;

  const spoke = lastContact(c);
  const today = toLocalDateStr(new Date(now));
  const auto = c.activity?.followUpAuto ?? false;
  const later = c.activity?.followUpOn && (!auto || c.activity.followUpOn > today) ? c.activity.followUpOn : null;
  const addNote = (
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
  );

  return (
    <div className="space-y-4">
      <button type="button" className={pillSmNeutral} onClick={onBack}>
        ← Back
      </button>
      <section className={`${card} p-4 tab:p-5`}>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <Initials name={c.name} large />
            <div className="min-w-0 space-y-1">
              <h1 className="font-display text-xl font-semibold break-words text-[var(--ink)] tab:text-2xl">{c.name}</h1>
              <p className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
                <StagePill clinic={c} now={now} />
                <span>
                  {PLAN_TIER_LABELS[c.tier]}
                  {c.mark !== 'normal' && ` · ${MARKS[c.mark]}`}
                  {c.status !== 'active' && ' · Locked'}
                </span>
              </p>
            </div>
          </div>
          <div className="flex w-full gap-2 tab:w-auto">
            {whatsapp && (
              <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={`${btnPrimary} inline-flex flex-1 items-center justify-center tab:flex-none`} onClick={() => void platformAdminService.noteWhatsApp(c.id).catch(() => {}).then(() => onSpoke(c, 'WhatsApp opened with a ready message.')).then(load)}>
                WhatsApp
              </a>
            )}
            {email && (
              <button type="button" className={`${whatsapp ? btnSecondary : btnPrimary} flex-1 tab:flex-none`} onClick={() => setWriting(true)}>
                Email
              </button>
            )}
            {detail && (
              <KebabMenu trigger={{ label: 'More', className: btnSecondary }}>
                {(close) => (
                  <>
                    <button type="button" className={menuItem} onClick={() => { close(); setChanging(true); }}>
                      Change plan
                    </button>
                    {detail.admins.length > 1 && (
                      <button type="button" className={menuItem} onClick={() => { close(); setPicking(contact ?? detail.admins[0].userId); }}>
                        Change main contact
                      </button>
                    )}
                    <button type="button" className={menuItem} onClick={() => { close(); setMarking(c.mark); }}>
                      Change account type
                    </button>
                  </>
                )}
              </KebabMenu>
            )}
          </div>
        </header>
        <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-[var(--border)] pt-3 tab:grid-cols-4">
          <Fact label="Main contact" value={c.contactName ?? 'No name saved'} />
          <Fact label="Phone" value={c.phone ? [c.phone.startsWith('+') ? null : c.countryCode, c.phone].filter(Boolean).join(' ') : 'Not saved'} />
          <Fact label="Email" value={email ?? 'Not confirmed'} />
          <div className="min-w-0">
            <dt className="text-xs text-[var(--muted)]">Last contacted</dt>
            <dd className={`text-sm font-semibold ${spoke?.failed ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>{contactLine(c, now)}</dd>
            <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
              {!later ? 'No follow-up date' : auto ? `Off your to-do list until ${formatDateDMY(later)}` : `Follow up ${later <= today ? 'today' : formatDateDMY(later)}`}
              <button type="button" className={pillSmNeutral} onClick={() => onLater(c)}>
                {later ? 'Change' : 'Set a date'}
              </button>
            </dd>
          </div>
        </dl>
      </section>

      {!changing && <ErrorNote message={error} />}
      {writing && c.contactEmail && (
        <SendEmail to={c.contactEmail} subject={message.subject} text={message.text} clinicId={c.id} onClose={() => setWriting(false)} onSent={() => { setWriting(false); void onSpoke(c, 'Email on its way.').then(load); }} />
      )}
      <PaymentChecks checks={checks} now={now} onAnswered={async () => void (await Promise.all([load(), onChanged()]))} />
      {c.requests.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--amber)] bg-[var(--amber-light)] px-4 py-3 text-sm text-[var(--amber-strong)]">
          <p>
            <span className="font-semibold">Requested {PLAN_TIER_LABELS[r.tier]}</span>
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

      {c.quiet?.canWarn && (
        <Quiet line="No patient or visit since it joined, over 3 months ago. A warning email gives them 30 days." button="Send warning" busy={busy} onClick={() => setWarning(true)} />
      )}
      {c.quiet?.warningWaiting && <Quiet line="The warning email is being sent." />}
      {c.quiet?.deleteFrom && c.quiet.warnedAt && (
        <Quiet line={`Warned on ${formatDateDMY(dayOf(c.quiet.warnedAt))}. ${dayHasCome(c.quiet.deleteFrom, now) ? 'The 30 days are over: you can delete it below.' : `Wait until ${formatDateDMY(c.quiet.deleteFrom)} before deleting it.`}`} />
      )}
      {c.quiet?.canArchive && (
        <Quiet line="Nobody has used it for 6 months. Archiving hides it from your lists and counts. Nothing is deleted." button="Archive" busy={busy} onClick={() => void act(() => platformAdminService.setArchived(c.id, true))} />
      )}
      {c.quiet?.archived && (
        <Quiet line="Archived. It comes back by itself when somebody uses it." button="Bring back" busy={busy} onClick={() => void act(() => platformAdminService.setArchived(c.id, false))} />
      )}

      <div role="group" aria-label="Part" className={segGroup}>
        {PARTS.map(([p, label]) => (
          <button key={p} type="button" aria-pressed={part === p} className={segBtn(part === p)} onClick={() => setPart(p)}>
            {label}
          </button>
        ))}
      </div>

      {part === 'overview' && (
        <div className="grid items-start gap-4 desktop:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            {c.visits < STARTED_VISITS && <GettingStarted clinic={c} onEmail={email ? () => setWriting(true) : undefined} />}
          <SectionCard title="Usage">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 tab:grid-cols-3">
              <Limit label="Visits this month" used={c.visitsThisMonth} max={c.visitCap} warnAt={c.visitCap} sub={`${c.visitsLastMonth} last month`} />
              <Fact label="Total visits" value={c.visits.toLocaleString('en-IN')} />
              <Fact label="Total patients" value={c.patients.toLocaleString('en-IN')} />
              <Fact label="Last used" value={upperFirst(ago(c.activity?.lastUsedAt ?? c.lastActiveAt, now))} />
              <Fact label="Last visit recorded" value={upperFirst(ago(c.lastVisitSavedAt, now))} />
              <Fact label="Joined" value={c.joinedAt ? formatDateDMY(dayOf(c.joinedAt)) : 'Not known'} />
            </dl>
            {weeks?.some((w) => w.visits > 0) && (
              <>
                <h3 className="mt-5 mb-1 text-sm font-semibold text-[var(--ink)]">Visits by week, last 8 weeks</h3>
                <BarChart categories={weeks.map((w) => formatDateDM(w.from))} series={[{ label: 'Visits', color: SERIES_COLORS[2], values: weeks.map((w) => w.visits) }]} height={170} />
              </>
            )}
            <h3 className="mt-5 mb-2 text-sm font-semibold text-[var(--ink)]">Added in the last 30 days</h3>
            {!detail ? (
              <LoadingRows rows={2} />
            ) : used.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">Nothing added.</p>
            ) : (
              <ul className="grid grid-cols-3 gap-2 tab:grid-cols-4">
                {used.map(([key, one, many]) => (
                  <li key={key} className="rounded-xl bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]">
                    <span className="font-num block text-lg font-semibold tabular-nums text-[var(--ink)]">{detail.used[key]}</span> {detail.used[key] === 1 ? one : many}
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
          </div>
          <div className="space-y-4">
            <SectionCard title="Notes" subtitle="Internal. Not visible to the clinic">
              <div className="space-y-3">
                {addNote}
                {detail && <History rows={detail.history.filter((h) => h.note).slice(0, 3)} />}
              </div>
            </SectionCard>
            <ClinicPeople people={people} now={now} />
          </div>
        </div>
      )}
      {part === 'plan' && (
        <div className="grid items-start gap-4 desktop:grid-cols-2">
          <SectionCard title="Plan and limits" badge={<Pill tone="teal">{PLAN_TIER_LABELS[c.tier]}</Pill>}
            action={
              <button type="button" className={`${pillSmAccent} ml-auto`} disabled={busy || !detail} onClick={() => setChanging(true)}>
                Change plan
              </button>
            }>
            <dl className="mb-4 grid grid-cols-2 gap-x-6 gap-y-4">
              <Fact label="Plan ends" value={planEnds(c)} />
              <Fact label="Account type" value={MARKS[c.mark]} />
            </dl>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 tab:grid-cols-4 desktop:grid-cols-2">
              <Limit label="Visits this month" used={c.visitsThisMonth} max={c.visitCap} warnAt={c.visitCap} sub={`${c.visitsLastMonth} last month`} />
              <Limit label="Therapists" used={c.therapists} max={c.maxTherapists} sub={c.therapistsWithoutLogin ? `${c.therapistsWithoutLogin} without a login` : 'All with a login'} />
              <Limit label="Office logins" used={c.officeLogins} max={c.maxOfficeLogins} sub="Admins and managers who don’t treat" />
              <Limit label="Front desk logins" used={c.frontDesk} max={c.maxFrontDesk} />
            </dl>
            {c.waitingInvites > 0 && <p className="mt-3 text-xs text-[var(--muted)]">{c.waitingInvites} {c.waitingInvites === 1 ? 'person has' : 'people have'} never signed in.</p>}
            {over.length > 0 && <p className="mt-4 rounded-xl bg-[var(--amber-light)] px-3 py-2 text-sm font-medium text-[var(--amber-strong)]">Over limit: {over.join(', ')}</p>}
          </SectionCard>
          <ClinicPayments clinic={c} money={money} onChanged={async () => void (await Promise.all([load(), onChanged()]))} />
        </div>
      )}
      {part === 'history' && (
        <SectionCard title="Notes and history" subtitle="Internal. Not visible to the clinic">
          <div className="space-y-3">
            {addNote}
            {detail && <History rows={detail.history} />}
          </div>
        </SectionCard>
      )}

      {part === 'overview' && <DeleteClinic key={c.id} clinic={c} hasRecords={detail?.hasRecords} open={deleting} onOpen={setDeleting} onDeleted={() => { onBack(); void onChanged(); }} />}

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
      {marking !== null && (
        <Choose
          title="Change account type"
          options={(Object.keys(MARKS) as BillingMark[]).map((m) => [m, MARKS[m]])}
          value={marking}
          now={c.mark}
          help={marking === 'normal' ? 'Counts as a paying account.' : marking === 'free' ? 'Not counted as a paying account.' : 'Treated as a test clinic: left out of every count and message.'}
          onPick={(m) => setMarking(m as BillingMark)}
          onClose={() => setMarking(null)}
          onSave={() => {
            const mark = marking;
            setMarking(null);
            void act(() => platformAdminService.setFlags(c.id, mark, contact));
          }}
        />
      )}
      {picking !== null && detail && (
        <Choose
          title="Change main contact"
          options={detail.admins.map((a) => [a.userId, a.name ? `${a.name}, ${a.email}` : a.email])}
          value={picking}
          now={contact}
          help="Emails, receipts and renewal reminders go to this person."
          onPick={setPicking}
          onClose={() => setPicking(null)}
          onSave={() => {
            const to = picking;
            setPicking(null);
            void act(() => platformAdminService.setFlags(c.id, c.mark, to));
          }}
        />
      )}
      <ConfirmDialog
        open={warning}
        title="Send the warning?"
        message={`${c.contactEmail ?? 'The main contact'} is told that ${c.name} may be deleted after 30 days if they do not add a patient or reply. Send this only if your Terms say that unused free clinics may be deleted.`}
        confirmLabel="Send warning"
        onCancel={() => setWarning(false)}
        onConfirm={() => {
          setWarning(false);
          void act(() => platformAdminService.warnEmpty(c.id));
        }}
      />
      <ConfirmDialog
        open={closing !== null}
        title="Close this plan request?"
        message="Its payment page will stop working. The clinic can send a new request."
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
