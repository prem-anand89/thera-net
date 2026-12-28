import { useCallback, useEffect, useMemo, useState } from 'react';
import { btnPrimary, btnSecondary, ConfirmDialog, Field, inputCls } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { PlanTier, UUID } from '@/domain/types';
import { platformAdminService, type AdminClinic, type Audience, type Broadcast, type BroadcastKind } from '@/services/platformAdminService';
import { card } from './ClinicList';
import { clinicStage, type ClinicStage } from './clinicStage';

const STAGES: [ClinicStage, string][] = [['inUse', 'Active clinics'], ['quiet', 'Inactive clinics'], ['stuck', 'Not started'], ['new', 'New clinics']];
const TIERS: PlanTier[] = ['lite', 'solo', 'clinic', 'clinic_plus'];
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One email to many clinics, sent by the server as TheraNet. Test and archived clinics never get one. */
export function MessagesPage({ clinics, now }: { clinics: AdminClinic[]; now: number }) {
  const real = useMemo(() => clinics.filter((c) => c.mark !== 'test' && !c.quiet?.archived).sort((a, b) => a.name.localeCompare(b.name)), [clinics]);
  const [who, setWho] = useState('all');
  const [picked, setPicked] = useState<UUID[]>([]);
  const [kind, setKind] = useState<BroadcastKind>('notice');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<Audience | null>(null);
  const [sent, setSent] = useState<Broadcast[] | null>(null);
  const [confirm, setConfirm] = useState(false);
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

  const people = audience?.people.length ?? 0;
  const written = subject.trim() !== '' && body.trim() !== '';
  const first = audience?.people[0];
  const preview = (text: string) => text.replaceAll('{name}', first?.name ?? 'there').replaceAll('{clinic}', first?.clinic ?? 'your clinic');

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
          <ul aria-label="Clinics" className="max-h-56 overflow-y-auto rounded-xl border border-[var(--border)] px-3 py-1">
            {real.map((c) => (
              <li key={c.id}>
                <label className="flex min-h-11 items-center gap-2.5 text-sm text-[var(--ink)]">
                  <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))} />
                  <span className="min-w-0 break-words">{c.name}</span>
                </label>
              </li>
            ))}
          </ul>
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
        {written && (
          <div aria-label="Preview" role="group" className="rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3.5 py-3 text-sm text-[var(--ink)]">
            <p className="text-xs text-[var(--muted)]">As {first ? (first.name ?? first.email) : 'the first person'} will see it</p>
            <p className="mt-1 font-semibold break-words">{preview(subject)}</p>
            <p className="mt-1 whitespace-pre-wrap break-words">{preview(body)}</p>
          </div>
        )}
        <p role="status" className="text-sm text-[var(--muted)]">
          {audience === null
            ? 'Counting…'
            : `Goes to ${people === 1 ? '1 person' : `${people} people`}${audience.stopped > 0 ? `; ${audience.stopped} stopped product news` : ''}.`}
        </p>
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
          <button type="button" className={btnPrimary} disabled={busy || !written || people === 0} onClick={() => setConfirm(true)}>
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
                {formatDateDMY(b.at.slice(0, 10))} · {b.kind === 'news' ? 'Product news' : 'Important notice'} · {b.sent} of {b.total} sent
                {b.failing > 0 ? ` · ${b.failing} being tried again` : ''}
              </p>
            </li>
          ))}
        </ul>
        <p className="text-xs text-[var(--muted)]">Up to 200 a day go out; the rest follow the next day.</p>
      </section>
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
