import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { btnPrimary, btnSecondary, ConfirmDialog, ErrorNote, Field, inputCls, LoadingRows, pillSmNeutral, SectionCard, segBtn, segGroup, SheetDialog } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { currencySymbol, formatAmount } from '@/domain/money';
import { officeLogins, type TierNumbers } from '@/domain/planNumbers';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { ago } from './clinicStage';
import { platformAdminService, type AdminPrices } from '@/services/platformAdminService';

import { changedPlans, changeDays, changeNotes, changesBetween, FIELDS, hasField, listOn, readForm, TIERS, toForm, type Change, type FieldKey, type PriceForm, type PriceList } from './priceChange';

const dayAfter = (day: string, n = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const limit = (n: number | null) => (n === null ? 'No limit' : n === 0 ? 'None' : String(n));

/** What changes, by plan: "Monthly price ₹399 → ₹429". */
function ChangeList({ changes }: { changes: Change[] }) {
  return (
    <div className="space-y-3">
      {[...new Set(changes.map((c) => c.group))].map((group) => (
        <div key={group}>
          <p className="text-sm font-semibold text-[var(--ink)]">{group}</p>
          <ul>
            {changes.filter((c) => c.group === group).map((c) => (
              <li key={c.label} className="flex flex-wrap items-baseline justify-between gap-x-4 py-0.5 text-sm">
                <span className="text-[var(--muted)]">{c.label}</span>
                <span className="font-num tabular-nums">
                  <span className="text-[var(--muted)]">{c.from}</span> <span aria-label="to">→</span> <span className="font-semibold text-[var(--ink)]">{c.to}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function PlanNow({ name, n }: { name: string; n: TierNumbers }) {
  const rows: [string, string][] = [['Therapists', limit(n.therapists)], ['Office logins', limit(officeLogins(n))], ['Front desk logins', limit(n.frontDesk)], ['Visits a month', limit(n.visitsPerMonth)], ['Exercises', limit(n.exercises)], ['Home programs', limit(n.activePrograms)]];
  return (
    <div className="rounded-xl border border-[var(--border)] px-3.5 py-3">
      <p className="text-sm font-semibold text-[var(--ink)]">{name}</p>
      <p className="font-num mt-1 text-xl font-semibold tabular-nums text-[var(--ink)]">
        {n.monthlyPaise === null ? 'Free' : formatAmount(n.monthlyPaise)}
        {n.monthlyPaise !== null && <span className="text-xs font-normal text-[var(--muted)]"> a month</span>}
      </p>
      <p className="min-h-4 text-xs text-[var(--muted)]">{n.yearlyPerMonthPaise !== null && `${formatAmount(n.yearlyPerMonthPaise)} a month, paid yearly (${formatAmount(n.yearlyPerMonthPaise * 12)})`}</p>
      <dl className="mt-3 space-y-0.5 border-t border-[var(--border)] pt-2 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt className="text-[var(--muted)]">{label}</dt>
            <dd className="font-medium text-[var(--ink)]">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const Terms = ({ list }: { list: PriceList }) => (
  <p className="mt-3 text-sm text-[var(--muted)]">
    Yearly launch price: {list.terms.launchUntil === null ? 'no end date' : `for clinics joining by ${formatDateDMY(list.terms.launchUntil)}`}. An extra clinic pays {list.terms.extraClinicPercent}% of the price.
  </p>
);

/** The form: every plan side by side. Nothing is saved before "Review changes" and "Confirm". */
function Edit({ prices, now, onClose, onSaved }: { prices: AdminPrices; now: PriceList; onClose: () => void; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<PriceForm>(() => toForm(now));
  const [startsOn, setStartsOn] = useState(dayAfter(prices.today));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<{ list: PriceList; changes: Change[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (tier: (typeof TIERS)[number], key: FieldKey, value: string) => setForm((f) => ({ ...f, plans: { ...f.plans, [tier]: { ...f.plans[tier], [key]: value } } }));

  function check() {
    const list = readForm(form);
    if ('problem' in list) return setError(list.problem);
    const changes = changesBetween(now, list);
    if (changes.length === 0) return setError('Nothing has changed yet.');
    if (!startsOn || startsOn < prices.today) return setError('Choose today or a later day.');
    setError(null);
    setReview({ list, changes });
  }
  async function save() {
    if (!review || busy) return;
    setBusy(true);
    setError(null);
    try {
      await platformAdminService.savePrices(startsOn, changedPlans(now, review.list), review.changes.some((c) => c.kind === 'offer') ? review.list.terms : null, note.trim());
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <SectionCard title="Change prices" subtitle="Leave a limit empty for no limit">
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 desktop:grid-cols-4">
          {TIERS.map((t) => (
            <fieldset key={t} className="min-w-0 rounded-xl border border-[var(--border)] px-3.5 pt-1 pb-3">
              <legend className="px-1 text-sm font-semibold text-[var(--ink)]">{PLAN_TIER_LABELS[t]}</legend>
              <div className="space-y-2">
                {FIELDS.map(({ key, label }) =>
                  hasField(t, key) ? (
                    <label key={key} className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                      <span>{label}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {(key === 'monthly' || key === 'yearly') && currencySymbol()}
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={`${PLAN_TIER_LABELS[t]}: ${label}`}
                          placeholder={key === 'yearly' ? 'None' : 'No limit'}
                          className={`${inputCls} font-num !w-24 text-right tabular-nums`}
                          value={form.plans[t][key]}
                          onChange={(e) => set(t, key, e.target.value)}
                        />
                      </span>
                    </label>
                  ) : (
                    <p key={key} className="flex min-h-10 items-center justify-between text-xs text-[var(--muted)]">
                      <span>{label}</span> <span>Free</span>
                    </p>
                  )
                )}
              </div>
            </fieldset>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 desktop:grid-cols-4">
          <Field label="Launch price for clinics joining by">
            <input type="date" className={inputCls} value={form.launchUntil} onChange={(e) => setForm({ ...form, launchUntil: e.target.value })} />
          </Field>
          <Field label="An extra clinic pays (% of the price)">
            <input type="text" inputMode="numeric" className={inputCls} value={form.extraClinicPercent} onChange={(e) => setForm({ ...form, extraClinicPercent: e.target.value })} />
          </Field>
          <Field label="Starts on">
            <input type="date" className={inputCls} min={prices.today} value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          </Field>
          <Field label="Internal note">
            <input type="text" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        {!review && <ErrorNote message={error} />}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} onClick={check}>
            Review changes
          </button>
          <button type="button" className={btnSecondary} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
      {review && (
        <SheetDialog
          open
          title={startsOn === prices.today ? 'New prices from today' : `New prices from ${formatDateDMY(startsOn)}`}
          onClose={() => setReview(null)}
          busy={busy}
          error={error}
          footer={
            <>
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => setReview(null)}>
                Back
              </button>
              <button type="button" className={btnPrimary} disabled={busy} onClick={() => void save()}>
                {busy ? 'Saving…' : startsOn === prices.today ? 'Confirm, start today' : 'Confirm and schedule'}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <ChangeList changes={review.changes} />
            <ul className="list-disc space-y-1.5 rounded-xl bg-[var(--amber-light)] py-3 pr-4 pl-8 text-sm text-[var(--amber-strong)]">
              {changeNotes(review.changes, prices, startsOn).map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        </SheetDialog>
      )}
    </SectionCard>
  );
}

function Website({ website, busy, onRebuild }: { website: AdminPrices['website']; busy: boolean; onRebuild: () => void }) {
  const at = Date.now();
  let line: ReactNode = 'It is asked to rebuild on the day a change starts. Not asked yet.';
  if (website) {
    const when = ago(website.askedAt, at);
    if (website.message === 'not_set') line = 'Not connected. Save the website’s deploy hook in Supabase, under Edge Functions, Secrets, with the name WEBSITE_DEPLOY_HOOK. Until then, rebuild the website yourself after a change.';
    else if (website.ok) line = `Rebuild started ${when}. The new prices show once it has finished.`;
    else if (website.ok === null) line = at - Date.parse(website.askedAt) > 120_000 ? `Asked ${when}, but there was no answer.` : 'Asked just now. Waiting for an answer.';
    else line = `The last rebuild did not start (${when}). ${website.message ?? ''}`;
  }
  const bad = website !== null && website.ok !== true && !(website.ok === null && at - Date.parse(website.askedAt) <= 120_000);
  return (
    <SectionCard title="Website" subtitle="Shows the prices it had when it was last built">
      <p role="status" className={`text-sm ${bad ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>{line}</p>
      <button type="button" className={`${btnSecondary} mt-3`} disabled={busy} onClick={onRebuild}>
        {bad ? 'Try again' : 'Rebuild website'}
      </button>
    </SectionCard>
  );
}

type Notice = Awaited<ReturnType<typeof platformAdminService.priceNotices>>[number];
/** Clinics whose agreed price is below the list, and who have not been told: nothing changes for them until they are. */
function Notices({ notices, busy, onSend }: { notices: Notice[]; busy: boolean; onSend: (list: Notice[]) => void }) {
  const [asking, setAsking] = useState(false);
  const can = notices.filter((n) => n.canEmail);
  if (notices.length === 0) return null;
  return (
    <SectionCard
      title="Price notices to send"
      subtitle="These clinics keep their agreed price until 30 days after the notice"
      action={
        <button type="button" className={btnPrimary} disabled={busy || can.length === 0} onClick={() => setAsking(true)}>
          Send {can.length === 1 ? 'notice' : `${can.length} notices`}
        </button>
      }
    >
      <ul className="divide-y divide-[var(--border)] text-sm">
        {notices.map((n) => (
          <li key={n.clinicId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
            <span className="font-medium break-words text-[var(--ink)]">{n.clinic}</span>
            <span className="font-num tabular-nums text-[var(--muted)]">
              {formatAmount(n.oldPaise)} <span aria-label="to">→</span> <span className="font-semibold text-[var(--ink)]">{formatAmount(n.newPaise)}</span> a {n.period}, {n.canEmail ? `renewals from ${formatDateDMY(n.from)}` : 'no confirmed email'}
            </span>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={asking}
        title={`Email ${can.length} ${can.length === 1 ? 'clinic' : 'clinics'} about the new price?`}
        message="Each gets its old and new price, and the first renewal it applies to. An email that was sent cannot be taken back."
        confirmLabel={can.length === 1 ? 'Send notice' : 'Send notices'}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          onSend(can);
        }}
      />
    </SectionCard>
  );
}

type RemindersState = Awaited<ReturnType<typeof platformAdminService.reminders>>;
function Reminders({ state, busy, onSet }: { state: RemindersState; busy: boolean; onSet: (on: boolean) => void }) {
  return (
    <SectionCard title="Renewal reminders" subtitle="By email, 7 days and 1 day before a paid plan ends">
      <div role="group" aria-label="Renewal reminders" className={segGroup}>
        {[true, false].map((on) => (
          <button key={String(on)} type="button" aria-pressed={state.on === on} disabled={busy} className={segBtn(state.on === on)} onClick={() => state.on !== on && onSet(on)}>
            {on ? 'On' : 'Off'}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-[var(--ink)]">{state.on ? 'Each has the clinic’s own amount and payment link. Complimentary and test clinics get none.' : 'No clinic gets a reminder. Send them yourself from each clinic’s page.'}</p>
      <p className="mt-1 text-xs text-[var(--muted)]">Sent in the last 30 days: {state.sent}</p>
      {state.failing > 0 && <p className="mt-1 text-sm font-medium text-[var(--amber-strong)]">Not delivered yet: {state.failing}. They are tried again.</p>}
    </SectionCard>
  );
}

/** Prices and limits: what is in force, what is scheduled, changing them, and the history. */
export function PricesPage() {
  const [prices, setPrices] = useState<AdminPrices | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [reminders, setReminders] = useState<RemindersState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, n, r] = await Promise.all([platformAdminService.prices(), platformAdminService.priceNotices(), platformAdminService.reminders()]);
      setPrices(p);
      setNotices(n);
      setReminders(r);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  // The website's answer comes a few seconds after it was asked.
  const waiting = prices?.website?.ok === null && Date.now() - Date.parse(prices.website.askedAt) < 60_000;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => void load(), 4000);
    return () => clearTimeout(timer);
  }, [waiting, prices, load]);

  async function act(run: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await run();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!prices) return error ? <ErrorNote message={error} /> : <LoadingRows rows={6} />;
  const now = listOn(prices, prices.today);
  const days = changeDays(prices);
  const next = days.filter((d) => d > prices.today).sort()[0];
  const past = days.filter((d) => d <= prices.today);
  return (
    <div className="space-y-4">
      <ErrorNote message={error} />
      {editing ? (
        <Edit
          prices={prices}
          now={now}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            await load();
            setEditing(false);
            window.scrollTo(0, 0);
          }}
        />
      ) : (
        <SectionCard
          title="Prices and limits now"
          action={
            !next && (
              <button type="button" className={btnPrimary} onClick={() => setEditing(true)}>
                Change prices
              </button>
            )
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 desktop:grid-cols-4">
            {TIERS.map((t) => (
              <PlanNow key={t} name={PLAN_TIER_LABELS[t]} n={now.plans[t]} />
            ))}
          </div>
          <Terms list={now} />
        </SectionCard>
      )}
      {next && (
        <SectionCard
          title={`Scheduled for ${formatDateDMY(next)}`}
          subtitle={prices.notes[next] ?? 'Starts at midnight, India time'}
          action={
            <button type="button" className={pillSmNeutral} disabled={busy} onClick={() => setCancelling(true)}>
              Remove this change
            </button>
          }
        >
          <ChangeList changes={changesBetween(now, listOn(prices, next))} />
        </SectionCard>
      )}
      <Notices notices={notices} busy={busy} onSend={(list) => void act(() => platformAdminService.sendPriceNotices(Object.fromEntries(list.map((n) => [n.clinicId, n.newPaise]))))} />
      <div className="grid grid-cols-1 items-start gap-4 desktop:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <SectionCard title="Price history">
          <ul className="divide-y divide-[var(--border)]">
            {past.map((day, i) => (
              <li key={day} className="space-y-2 py-3 first:pt-0 last:pb-0">
                <p className="flex flex-wrap justify-between gap-2 text-xs text-[var(--muted)]">
                  <span className="font-semibold text-[var(--ink)]">From {formatDateDMY(day)}</span>
                  {prices.notes[day] && <span>{prices.notes[day]}</span>}
                </p>
                {i === past.length - 1 ? <p className="text-sm text-[var(--muted)]">First prices</p> : <ChangeList changes={changesBetween(listOn(prices, dayAfter(day, -1)), listOn(prices, day))} />}
              </li>
            ))}
          </ul>
        </SectionCard>
        <div className="space-y-4">
          {reminders && <Reminders state={reminders} busy={busy} onSet={(on) => void act(() => platformAdminService.setReminders(on))} />}
          <Website website={prices.website} busy={busy} onRebuild={() => void act(() => platformAdminService.rebuildWebsite())} />
        </div>
      </div>
      <ConfirmDialog
        open={cancelling}
        title="Remove the scheduled change?"
        message="Today’s prices and limits stay as they are."
        confirmLabel="Remove change"
        onCancel={() => setCancelling(false)}
        onConfirm={() => {
          setCancelling(false);
          void act(() => platformAdminService.cancelPrices());
        }}
      />
    </div>
  );
}
