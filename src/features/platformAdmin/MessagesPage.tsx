import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { btnPrimary, btnSecondary, ConfirmDialog, Field, inputCls, pillSmNeutral, segBtn, segGroup } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { PlanTier, UUID } from '@/domain/types';
import { platformAdminService, type AdminClinic, type Audience, type Broadcast, type BroadcastKind } from '@/services/platformAdminService';
import { AutoEmails } from './AutoEmails';
import { card } from './ClinicList';
import { EmailPreview } from './EmailPreview';
import { clinicStage, dayOf, type ClinicStage } from './clinicStage';
import { messageTemplates, type MessageTemplate } from './messageTemplates';

const STAGES: [ClinicStage, string][] = [['inUse', 'Active clinics'], ['quiet', 'Inactive clinics'], ['stuck', 'Not started'], ['new', 'New clinics']];
const TIERS: PlanTier[] = ['lite', 'solo', 'clinic', 'clinic_plus'];
/** The template for clinics nobody uses. */
const READY = { stuck: 'Help getting started', quiet: 'Ask for feedback' } as const;
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Emails to clinics, sent by the server as TheraNet: one the owner writes now, or those that go by themselves. */
export function MessagesPage(props: { clinics: AdminClinic[]; now: number; /** Who it starts addressed to, with the matching template. */ to?: 'stuck' | 'quiet' }) {
  const [view, setView] = useState<'write' | 'auto'>('write');
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Kind of email" className={segGroup}>
        <button type="button" aria-pressed={view === 'write'} className={segBtn(view === 'write')} onClick={() => setView('write')}>
          Write one
        </button>
        <button type="button" aria-pressed={view === 'auto'} className={segBtn(view === 'auto')} onClick={() => setView('auto')}>
          Automatic
        </button>
      </div>
      {/* Kept while the other view is open, so what is typed is still there on return. */}
      <div hidden={view !== 'write'}>
        <WriteMessage {...props} />
      </div>
      {view === 'auto' && <AutoEmails />}
    </div>
  );
}

/** One email to many clinics. Test and archived clinics never get one. */
function WriteMessage({ clinics, now, to }: { clinics: AdminClinic[]; now: number; to?: 'stuck' | 'quiet' }) {
  const real = useMemo(() => clinics.filter((c) => c.mark !== 'test' && !c.quiet?.archived).sort((a, b) => a.name.localeCompare(b.name)), [clinics]);
  const [who, setWho] = useState<string>(to ?? 'all');
  const templates = useMemo(() => messageTemplates(window.location.origin), []);
  const ready = to && templates.find((t) => t.name === READY[to]);
  const [picked, setPicked] = useState<UUID[]>([]);
  const [find, setFind] = useState('');
  const [kind, setKind] = useState<BroadcastKind>(ready?.kind ?? 'notice');
  const [subject, setSubject] = useState(ready?.subject ?? '');
  const [body, setBody] = useState(ready?.body ?? '');
  const [audience, setAudience] = useState<Audience | null>(null);
  const [sent, setSent] = useState<Broadcast[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  /** The template last put in, to tell it apart from what was typed since. */
  const [used, setUsed] = useState<MessageTemplate | null>(ready ?? null);
  /** A template waiting for a yes, because it would replace typed words. */
  const [replacing, setReplacing] = useState<MessageTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One per email, so pressing twice sends one; a new one after each.
  const [id, setId] = useState(() => crypto.randomUUID() as UUID);

  const ids = useMemo(() => {
    if (who === 'pick') return real.filter((c) => picked.includes(c.id)).map((c) => c.id);
    return real.filter((c) => who === 'all' || (TIERS.includes(who as PlanTier) ? c.tier === who : clinicStage(c, now) === who)).map((c) => c.id);
  }, [real, who, picked, now]);

  useEffect(() => {
    let live = true;
    setAudience(null);
    if (ids.length === 0) setAudience({ people: [], stopped: 0 });
    else
      platformAdminService.audience(ids, kind).then(
        (a) => live && setAudience(a),
        (e) => live && setError(reason(e))
      );
    return () => {
      live = false;
    };
  }, [ids, kind]);

  const readSent = useCallback(() => platformAdminService.broadcasts().then(setSent, (e) => setError(reason(e))), []);
  useEffect(() => void readSent(), [readSent]);
  // The newest goes out in the seconds after Send: count again until it has, a few times at most.
  const looks = useRef(0);
  const newest = sent?.[0];
  const going = newest !== undefined && newest.sent + newest.failing < newest.total && Date.now() - Date.parse(newest.at) < 120_000;
  useEffect(() => {
    if (!going) looks.current = 0;
    else if (looks.current < 10) {
      const timer = setTimeout(() => {
        looks.current += 1;
        void readSent();
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [going, sent, readSent]);

  const people = audience?.people.length ?? 0;
  const written = subject.trim() !== '' && body.trim() !== '';
  const first = audience?.people[0];
  const found = real.filter((c) => c.name.toLowerCase().includes(find.trim().toLowerCase()));
  const unfilled = /\[[^\]]+\]/.test(`${subject}\n${body}`);
  const preview = (text: string) => text.replaceAll('{name}', first?.name ?? 'there').replaceAll('{clinic}', first?.clinic ?? 'your clinic');

  function apply(t: MessageTemplate) {
    setSubject(t.subject);
    setBody(t.body);
    setKind(t.kind);
    setUsed(t);
    setReplacing(null);
    setNotice(null);
  }
  function choose(name: string) {
    const t = templates.find((x) => x.name === name);
    if (!t) return;
    const typed = (subject !== '' && subject !== used?.subject) || (body !== '' && body !== used?.body);
    if (typed) setReplacing(t);
    else apply(t);
  }

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }

  const sendTest = () =>
    run(async () => {
      await platformAdminService.sendTest({ id: crypto.randomUUID() as UUID, subject, body, kind });
      return 'A test is on its way to your own email.';
    });
  const sendAll = () =>
    run(async () => {
      const n = await platformAdminService.sendBroadcast({ id, subject, body, kind, clinics: ids });
      setId(crypto.randomUUID() as UUID);
      setSubject('');
      setBody('');
      void readSent();
      return `${many(n, 'email')} on the way.`;
    });

  return (
    <div className="grid gap-4 desktop:grid-cols-2 desktop:items-start">
      <section aria-label="New message" className={`${card} space-y-4 p-4 tab:p-5`}>
        <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Message clinics</h2>
        <Field label="Start from a template">
          {/* Back to the first line each time, so the same one can be put in again. */}
          <select className={inputCls} value="" onChange={(e) => choose(e.target.value)}>
            <option value="">Choose one, then edit it</option>
            {templates.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Send to">
          <select className={inputCls} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="all">All clinics</option>
            {STAGES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
            {TIERS.map((t) => (
              <option key={t} value={t}>
                On {PLAN_TIER_LABELS[t]}
              </option>
            ))}
            <option value="pick">Choose clinics</option>
          </select>
        </Field>
        {who === 'pick' && (
          <div className="rounded-xl border border-[var(--border)] p-2">
            <input type="search" className={inputCls} aria-label="Find a clinic" placeholder="Find a clinic" value={find} onChange={(e) => setFind(e.target.value)} />
            <div className="flex items-center justify-between gap-2 px-1 py-2 text-xs text-[var(--muted)]">
              <span>{picked.length} chosen</span>
              <span className="flex gap-2">
                <button type="button" className={pillSmNeutral} onClick={() => setPicked((p) => [...new Set([...p, ...found.map((c) => c.id)])])}>
                  Choose all
                </button>
                <button type="button" className={pillSmNeutral} onClick={() => setPicked([])}>
                  Clear
                </button>
              </span>
            </div>
            <ul aria-label="Clinics" className="max-h-56 overflow-y-auto px-1">
              {found.map((c) => (
                <li key={c.id}>
                  <label className="flex min-h-11 items-center gap-2.5 text-sm text-[var(--ink)]">
                    <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))} />
                    <span className="min-w-0 break-words">{c.name}</span>
                  </label>
                </li>
              ))}
              {found.length === 0 && <li className="py-3 text-sm text-[var(--muted)]">No clinic by that name.</li>}
            </ul>
          </div>
        )}
        <fieldset className="space-y-1">
          <legend className="mb-1 text-sm font-medium text-[var(--ink)]">Type</legend>
          {(
            [
              ['notice', 'Important notice', 'Terms, outages, app changes. Everyone chosen gets it.'],
              ['news', 'Product news', 'Has a link to stop it. Those who stopped are skipped.'],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className="flex min-h-11 items-start gap-2.5 py-1 text-sm text-[var(--ink)]">
              <input type="radio" name="kind" className="mt-1" checked={kind === value} onChange={() => setKind(value)} />
              <span>
                {label}
                <span className="block text-xs text-[var(--muted)]">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field label="Subject">
          <input type="text" className={inputCls} maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field label="Message">
          <textarea className={`${inputCls} min-h-48 leading-relaxed`} rows={8} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        <p className="text-xs text-[var(--muted)]">{'{name}'} and {'{clinic}'} are filled in for each person.</p>
        {unfilled && <p className="text-sm font-medium text-[var(--ink)]">Replace the parts in [square brackets] before sending.</p>}
      </section>
      <div className="space-y-4">
        <section aria-label="Check and send" className={`${card} space-y-3 p-4 tab:p-5`}>
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Preview</h2>
          {written ? (
            <div aria-label="Preview" role="group" className="space-y-1">
              <p className="text-xs text-[var(--muted)]">As {first ? (first.name ?? first.email) : 'the first person'} will see it</p>
              <EmailPreview subject={preview(subject)} body={preview(body)} footer={kind === 'news' ? 'With a link to stop product news.' : 'Sent to each clinic’s admins.'} />
            </div>
          ) : (
            <p className="text-sm text-[var(--muted)]">Write a subject and message, or start from a template.</p>
          )}
          <p role="status" className="text-sm font-medium text-[var(--ink)]">
            {audience === null
              ? 'Counting…'
              : `Goes to ${people === 1 ? '1 person' : `${people} people`}${audience.stopped > 0 ? `; ${audience.stopped} stopped product news` : ''}.`}
          </p>
          {people > 0 && (
            <details className="text-sm text-[var(--muted)]">
              <summary className="flex min-h-11 cursor-pointer items-center">See who</summary>
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {audience!.people.map((a) => (
                  <li key={a.email} className="break-words">
                    {a.name ?? a.email} · {a.clinic}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {unfilled && <p className="text-sm font-medium text-[var(--ink)]">Replace the parts in [square brackets] before sending.</p>}
          {error && (
            <p role="alert" className="text-sm text-[var(--error)]">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="rounded-xl bg-[var(--moss-light)] px-3.5 py-2.5 text-sm font-medium text-[var(--moss-strong)]">
              {notice}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy || !written || unfilled || people === 0} onClick={() => setConfirm(true)}>
              Send
            </button>
            <button type="button" className={btnSecondary} disabled={busy || !written} onClick={() => void sendTest()}>
              Send me a test
            </button>
          </div>
        </section>
        <section aria-label="Sent" className={`${card} space-y-2 p-4 tab:p-5`}>
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Sent</h2>
          {sent?.length === 0 && <p className="text-sm text-[var(--muted)]">Nothing sent yet.</p>}
          <ul className="divide-y divide-[var(--border)]">
            {sent?.map((b) => (
              <li key={b.id} className="py-2.5 text-sm">
                <p className="font-medium break-words text-[var(--ink)]">{b.subject}</p>
                <p className="text-xs text-[var(--muted)]">
                  {formatDateDMY(dayOf(b.at))} · {b.kind === 'news' ? 'Product news' : 'Important notice'} · {b.sent} of {b.total} sent
                  {b.failing > 0 ? ` · ${b.failing} being tried again` : ''}
                  {b.notDelivered > 0 && <span className="font-medium text-[var(--amber-strong)]"> · {b.notDelivered} not delivered</span>}
                </p>
              </li>
            ))}
          </ul>
          <p className="text-xs text-[var(--muted)]">Up to 200 a day go out; the rest follow the next day.</p>
        </section>
      </div>
      <ConfirmDialog
        open={replacing !== null}
        title="Replace what you wrote?"
        message="The subject and message will be replaced by the template."
        confirmLabel="Replace"
        onCancel={() => setReplacing(null)}
        onConfirm={() => replacing && apply(replacing)}
      />
      <ConfirmDialog
        open={confirm}
        title={`Send to ${people === 1 ? '1 person' : `${people} people`}?`}
        message="It cannot be taken back once it has gone."
        confirmLabel="Send"
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void sendAll();
        }}
      />
    </div>
  );
}
