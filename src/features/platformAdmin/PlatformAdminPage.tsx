import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { BrandLogo } from '@/components/BrandMark';
import { btnSecondary, LoadingRows, pillSmAccent, pillSmNeutral, segBtn, segGroup } from '@/components/ui';
import { formatDateDM } from '@/domain/fiscalYear';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { PlanTier } from '@/domain/types';
import { AdminAccessError, platformAdminService, type AdminClinic, type AdminHome as Home, type PaymentCheck, type PersonWithoutClinic } from '@/services/platformAdminService';
import { AdminHome, type ClinicActions } from './AdminHome';
import { card, ClinicList, Initials, type ListView } from './ClinicList';
import { ClinicPage } from './ClinicPage';
import { ago } from './clinicStage';
import { FollowUpSheet } from './FollowUpSheet';
import { comesBackOn, todo } from './followUps';
import { greet, readyMessage } from './messages';
import { ADMIN_TAB_LABELS, ADMIN_TABS, type AdminTab } from './tabs';
import { SendEmail } from './SendEmail';
import { PaymentChecks } from './PaymentChecks';
import { MessagesPage } from './MessagesPage';
import { PricesPage } from './PricesPage';
import { EnterCode, SetUpAuthenticator } from './SecondStep';

type Load =
  | { state: 'loading' }
  | { state: 'code' }
  | { state: 'refused' }
  | { state: 'failed'; message: string }
  | { state: 'ready'; home: Home; clinics: AdminClinic[]; people: PersonWithoutClinic[]; checks: PaymentCheck[]; at: number };

const EVERY_MS = 60_000;

/** What changes through the day: the clinics, with who uses them and what was said, and payments to check. */
async function readClinics(): Promise<{ clinics: AdminClinic[]; checks: PaymentCheck[] }> {
  const [all, checks, quiet, activity] = await Promise.all([platformAdminService.clinics(), platformAdminService.paymentChecks(), platformAdminService.quiet(), platformAdminService.activity()]);
  return { checks, clinics: all.map((c) => ({ ...c, quiet: quiet.find((q) => q.id === c.id), activity: activity.find((a) => a.id === c.id) })) };
}

/**
 * The owner's page (`/platform-admin`): every clinic, where it is stuck, and changing its plan. The server decides who may
 * see it; this page only shows what it answers. It shows counts, never a patient's details, and keeps nothing on the device.
 */
export function PlatformAdminPage() {
  const search = useSearch({ strict: false }) as { clinic?: string; tab?: AdminTab; setup?: number };
  const navigate = useNavigate();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [tab, setTab] = useState<AdminTab>(search.tab ?? 'home');
  const [view, setView] = useState<ListView>({ group: 'all', sort: 'needs', text: '' });
  const [emailTo, setEmailTo] = useState<'stuck' | 'quiet'>();
  const [writing, setWriting] = useState<AdminClinic | null>(null);
  const [later, setLater] = useState<AdminClinic | null>(null);
  /** What was just done for a clinic, with the day it comes back. */
  const [said, setSaid] = useState<{ clinic: AdminClinic; text: string; on: string | null } | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    let next: Load;
    try {
      const [home, people, lists] = await Promise.all([platformAdminService.home(), platformAdminService.peopleWithoutClinic(), readClinics()]);
      next = { state: 'ready', home, people, ...lists, at: Date.now() };
    } catch (e) {
      next = e instanceof AdminAccessError ? { state: e.need === 'code' ? 'code' : 'refused' } : { state: 'failed', message: e instanceof Error ? e.message : String(e) };
    }
    if (live.current) setLoad(next);
  }, []);
  const settingUp = search.setup === 1;
  useEffect(() => {
    if (!settingUp) void refresh();
  }, [refresh, settingUp]);

  // Home and the list keep up by themselves while they are on screen. One that fails leaves what is there, with its time.
  const watching = load.state === 'ready' && !search.clinic && (tab === 'home' || tab === 'clinics');
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void readClinics().then(
        (lists) => live.current && setLoad((l) => (l.state === 'ready' ? { ...l, ...lists, at: Date.now() } : l)),
        () => {}
      );
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [watching]);

  const go = (to: { clinic?: string; tab?: AdminTab }, replace = false) =>
    void navigate({ to: '/platform-admin', search: { ...(to.clinic ? { clinic: to.clinic } : {}), ...(to.tab && to.tab !== 'home' ? { tab: to.tab } : {}) }, ...(replace ? { replace } : {}) });
  const place = useRef(0);
  const open = (clinic: string) => {
    place.current = window.scrollY;
    go({ clinic, tab });
  };
  const show = (next: AdminTab) => {
    setTab(next);
    go({ tab: next }, true);
  };
  const clinic = load.state === 'ready' ? load.clinics.find((c) => c.id === search.clinic) : undefined;
  // A clinic opens at its top; going back, also with the browser, returns to the same place in the list.
  const opened = clinic?.id;
  useLayoutEffect(() => {
    if (!opened) return;
    window.scrollTo(0, 0);
    return () =>
      void requestAnimationFrame(() => {
        if (live.current) window.scrollTo(0, place.current);
      });
  }, [opened]);

  /** After a message: a clinic on the to-do list leaves it for some days. */
  async function spoke(c: AdminClinic, text: string) {
    const now = Date.now();
    const on = todo(c, now) ? comesBackOn(c, now) : null;
    setSaid({ clinic: c, text, on });
    try {
      if (on) await platformAdminService.setFollowUp(c.id, on, c.activity?.followUpNote ?? null, true);
    } catch {
      if (live.current) setSaid({ clinic: c, text, on: null });
    }
    await refresh();
  }
  const actions: ClinicActions = {
    onEmail: setWriting,
    // The link itself opens WhatsApp; this only notes it.
    onWhatsApp: (c) => void platformAdminService.noteWhatsApp(c.id).catch(() => {}).then(() => spoke(c, 'WhatsApp opened with a ready message.')),
    onLater: setLater,
  };
  const ready = writing && readyMessage(writing, window.location.origin, Date.now());

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <header className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface)] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 tab:px-6">
          <span className="flex min-w-0 items-center gap-2">
            <BrandLogo height={26} />
            <span className="truncate font-display font-semibold text-[var(--ink)]">Admin</span>
          </span>
          <Link to="/workspace" className={`${pillSmNeutral} shrink-0`}>
            Back to the app
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-4 px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] tab:px-6 tab:pt-6">
        {settingUp ? (
          <SetUpAuthenticator />
        ) : load.state === 'loading' ? (
          <LoadingRows rows={6} />
        ) : load.state === 'code' ? (
          <EnterCode onDone={() => void refresh()} />
        ) : load.state === 'refused' ? (
          <p className="py-10 text-center text-sm text-[var(--muted)]">This page isn’t available for your login.</p>
        ) : load.state === 'failed' ? (
          <div className="space-y-3 py-10 text-center text-sm text-[var(--muted)]">
            <p role="alert">{load.message}</p>
            <button type="button" className={btnSecondary} onClick={() => void refresh()}>
              Try again
            </button>
          </div>
        ) : clinic ? (
          <ClinicPage key={clinic.id} clinic={clinic} checks={load.checks.filter((c) => c.clinicId === clinic.id)} now={load.at} onBack={() => go({ tab })} onChanged={refresh} onSpoke={spoke} onLater={setLater} />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div role="group" aria-label="View" className={segGroup}>
                {ADMIN_TABS.map((t) => (
                  <button key={t} type="button" aria-pressed={tab === t} className={segBtn(tab === t)} onClick={() => { setEmailTo(undefined); show(t); }}>
                    {ADMIN_TAB_LABELS[t]}
                  </button>
                ))}
              </div>
              <span className="flex items-center gap-2 text-xs text-[var(--muted)]">
                Updated {new Date(load.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}
                <button type="button" className={pillSmNeutral} onClick={() => void refresh()}>
                  Refresh
                </button>
              </span>
            </div>
            {(tab === 'home' || tab === 'clinics') && <PaymentChecks checks={load.checks} now={load.at} onAnswered={refresh} onOpen={open} />}
            {tab === 'home' && (
              <AdminHome
                home={load.home}
                clinics={load.clinics}
                now={load.at}
                onOpen={open}
                onGroup={(group) => {
                  setView({ ...view, group, text: '' });
                  show('clinics');
                  window.scrollTo(0, 0);
                }}
                {...actions}
              />
            )}
            {tab === 'clinics' && <ClinicList clinics={load.clinics} now={load.at} view={view} onView={setView} onOpen={open} onEmailAll={(g) => { setEmailTo(g); show('messages'); window.scrollTo(0, 0); }} peopleCount={load.people.length} people={<People people={load.people} now={load.at} />} />}
            {tab === 'prices' && <PricesPage />}
            {tab === 'messages' && <MessagesPage key={emailTo ?? ''} clinics={load.clinics} now={load.at} to={emailTo} />}
          </>
        )}
      </main>
      {said && (
        <div role="status" className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm shadow-lg">
          <span className="min-w-0 flex-1 basis-52 text-[var(--ink)]">
            <span className="font-semibold">{said.text}</span>
            {said.on && ` ${said.clinic.name} is off your to-do list until ${formatDateDM(said.on)}.`}
          </span>
          <span className="flex gap-2">
            {said.on && (
              <button type="button" className={pillSmAccent} onClick={() => { setLater(load.state === 'ready' ? (load.clinics.find((c) => c.id === said.clinic.id) ?? said.clinic) : said.clinic); setSaid(null); }}>
                Change date
              </button>
            )}
            <button type="button" className={pillSmNeutral} onClick={() => setSaid(null)}>
              Close
            </button>
          </span>
        </div>
      )}
      {writing?.contactEmail && ready && (
        <SendEmail
          to={writing.contactEmail}
          subject={ready.subject}
          text={ready.text}
          clinicId={writing.id}
          onClose={() => setWriting(null)}
          onSent={() => {
            setWriting(null);
            void spoke(writing, 'Email on its way.');
          }}
        />
      )}
      {later && (
        <FollowUpSheet
          key={later.id}
          clinic={later}
          now={Date.now()}
          onClose={() => setLater(null)}
          onSaved={() => {
            setLater(null);
            void refresh();
          }}
        />
      )}
    </div>
  );
}

function People({ people, now }: { people: PersonWithoutClinic[]; now: number }) {
  const [writing, setWriting] = useState<PersonWithoutClinic | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  if (people.length === 0) return <p className="py-8 text-center text-sm text-[var(--muted)]">Everyone with a login has a clinic.</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--muted)]">Logins without a clinic: sign-up was not completed, or the clinic was deleted.</p>
      {sent && <p role="status" className="text-sm text-[var(--ink)]">Your email to {sent} is on its way.</p>}
      {writing && (
        <SendEmail
          to={writing.email}
          subject="Can we help you start with TheraNet?"
          text={`${greet(writing.name)}, this is TheraNet.\n\nYou signed up but haven’t set up your clinic yet. It takes about two minutes: ${window.location.origin}\n\nReply here if something stopped you.`}
          userId={writing.id}
          onClose={() => setWriting(null)}
          onSent={() => {
            setSent(writing.email);
            setWriting(null);
          }}
        />
      )}
      <ul className={`${card} divide-y divide-[var(--border)]`}>
        {people.map((p) => {
          const mail = p.confirmed && !p.invited;
          const plan = p.chosePlan ? PLAN_TIER_LABELS[p.chosePlan as PlanTier] : undefined;
          return (
            <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <Initials name={p.name ?? p.email} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--ink)]">{p.name ?? p.email}</p>
                  <p className="text-xs break-words text-[var(--muted)]">
                    {p.name && `${p.email} · `}
                    {p.invited ? 'Invited by a clinic' : 'Signed up'} {ago(p.signedUpAt, now)} · {p.confirmed ? `last signed in ${ago(p.lastSignInAt, now)}` : 'email not confirmed'}
                    {plan && ` · chose ${plan}`}
                  </p>
                </div>
              </div>
              {mail && (
                <button type="button" className={`${pillSmNeutral} shrink-0`} onClick={() => { setSent(null); setWriting(p); }}>
                  Email
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
