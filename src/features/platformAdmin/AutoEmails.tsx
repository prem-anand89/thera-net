import { useCallback, useEffect, useState } from 'react';
import { btnPrimary, btnSecondary, ConfirmDialog, Field, inputCls, LoadingRows, pillSmNeutral, SheetDialog } from '@/components/ui';
import { SwitchControl } from '@/components/SwitchControl';
import type { UUID } from '@/domain/types';
import { platformAdminService, type AutoEmail, type AutoEmailKind } from '@/services/platformAdminService';
import { card } from './ClinicList';
import { EmailPreview } from './EmailPreview';

const ABOUT: Record<AutoEmailKind, { title: string; when: string; news: boolean }> = {
  welcome: { title: 'Welcome', when: 'When a clinic is set up. Once.', news: false },
  alert: { title: 'Setup alert on the phone', when: 'The day after joining, if no visit is logged. Once, in the daytime, to admins with alerts on.', news: false },
  start: { title: 'Setup reminder, day 3', when: 'No visit logged 3 days after joining. Once, with what is still to do.', news: true },
  call: { title: 'Setup reminder, day 7', when: 'Still no visit 7 days after joining. Once, offering a call.', news: true },
  quiet: { title: 'We haven’t seen you', when: 'No visit for 14 days. Once each quiet spell.', news: true },
  upgrade: { title: 'Finish your upgrade', when: 'A plan asked for and not paid after 3 days. Once per request.', news: false },
};
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sample = (text: string) => text.replaceAll('{name}', 'Asha').replaceAll('{clinic}', 'Apex Physio').replaceAll('{paylink}', `${window.location.origin}/pay/…`).replaceAll('{pending}', '- Check your clinic hours\n- Log your first visit');
/** Its words are fixed. */
const isAlert = (e: AutoEmail) => e.kind === 'alert';

/** The emails that go by themselves, each with its own switch and wording. All start off. */
export function AutoEmails() {
  const [emails, setEmails] = useState<AutoEmail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turningOn, setTurningOn] = useState<AutoEmail | null>(null);
  const [editing, setEditing] = useState<AutoEmail | null>(null);
  const [busy, setBusy] = useState<AutoEmailKind | null>(null);

  const read = useCallback(() => platformAdminService.autoEmails().then(setEmails, (e) => setError(reason(e))), []);
  useEffect(() => void read(), [read]);

  async function set(email: AutoEmail, on: boolean) {
    setBusy(email.kind);
    setError(null);
    try {
      await platformAdminService.saveAutoEmail({ ...email, on });
      await read();
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-prose text-sm text-[var(--muted)]">
        Turning one on sends it only to clinics that become due from then on. A clinic gets at most one a week, apart from the welcome and the setup reminders, which stop at its first visit. Test and archived clinics get none.
      </p>
      {error && (
        <p role="alert" className="text-sm text-[var(--error)]">
          {error}
        </p>
      )}
      {!emails ? (
        !error && <LoadingRows rows={4} />
      ) : (
        <ul className="grid gap-3 desktop:grid-cols-2">
          {emails.map((email) => {
            const about = ABOUT[email.kind];
            return (
              <li key={email.kind} className={`${card} flex flex-col gap-3 p-4`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[var(--ink)]">{about.title}</h3>
                    <p className="text-sm text-[var(--muted)]">{about.when}</p>
                  </div>
                  <label className="flex min-h-11 shrink-0 cursor-pointer items-start gap-2">
                    <span className="text-xs text-[var(--muted)]">{email.on ? 'On' : 'Off'}</span>
                    <SwitchControl label={about.title} checked={email.on} disabled={busy !== null} onChange={(on) => (on ? setTurningOn(email) : void set(email, false))} />
                  </label>
                </div>
                <p className="truncate text-sm text-[var(--ink)]">“{sample(email.subject)}”</p>
                <div className="mt-auto flex items-center justify-between gap-3">
                  <span className="text-xs text-[var(--muted)]">{email.sent === 0 ? 'None sent in 30 days' : `${email.sent} sent in 30 days`}</span>
                  {!isAlert(email) && (
                    <button type="button" className={pillSmNeutral} aria-label={`Edit ${about.title}`} onClick={() => setEditing(email)}>
                      Edit
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={turningOn !== null}
        title={`Turn on “${turningOn ? ABOUT[turningOn.kind].title : ''}”?`}
        message={turningOn && isAlert(turningOn) ? `It will then go by itself: “${turningOn.subject} ${turningOn.body}”` : 'It will then go by itself, with the wording shown under Edit.'}
        confirmLabel="Turn on"
        onCancel={() => setTurningOn(null)}
        onConfirm={() => {
          const email = turningOn!;
          setTurningOn(null);
          void set(email, true);
        }}
      />
      {editing && (
        <EditAutoEmail
          email={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void read();
          }}
        />
      )}
    </div>
  );
}

function EditAutoEmail({ email, onClose, onSaved }: { email: AutoEmail; onClose: () => void; onSaved: () => void }) {
  const about = ABOUT[email.kind];
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tested, setTested] = useState(false);
  const written = subject.trim() !== '' && body.trim() !== '';

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      wide
      title={about.title}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={busy || !written}
            onClick={() => void run(async () => (await platformAdminService.saveAutoEmail({ ...email, subject, body }), onSaved()))}
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Subject">
          <input type="text" className={inputCls} maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field label="Message">
          <textarea className={`${inputCls} min-h-48 leading-relaxed`} rows={8} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        <p className="text-xs text-[var(--muted)]">
          {'{name}'} and {'{clinic}'} are filled in{email.kind === 'upgrade' ? ', and {paylink} is the link to pay' : email.kind === 'start' || email.kind === 'call' ? ', and {pending} lists what the clinic has not set up yet' : ''}.
        </p>
        <EmailPreview subject={sample(subject)} body={sample(body)} footer={about.news ? 'With a link to stop product news.' : 'Sent to the clinic’s main contact.'} />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={pillSmNeutral}
            disabled={busy || !written}
            onClick={() =>
              void run(async () => {
                await platformAdminService.sendTest({ id: crypto.randomUUID() as UUID, subject: sample(subject), body: sample(body), kind: about.news ? 'news' : 'notice' });
                setTested(true);
              })
            }
          >
            Send me a test
          </button>
          {tested && (
            <span role="status" className="text-sm text-[var(--moss-strong)]">
              On its way to your email.
            </span>
          )}
        </div>
      </div>
    </SheetDialog>
  );
}
