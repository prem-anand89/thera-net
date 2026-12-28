import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { BrandLogo } from '@/components/BrandMark';
import { btnSecondary, LoadingRows, pillSmNeutral, segBtn, segGroup } from '@/components/ui';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { PlanTier } from '@/domain/types';
import { AdminAccessError, platformAdminService, type AdminClinic, type AdminHome as Home, type PaymentCheck, type PersonWithoutClinic } from '@/services/platformAdminService';
import { AdminHome } from './AdminHome';
import { ago, card, ClinicList, Initials } from './ClinicList';
import { ClinicPage } from './ClinicPage';
import type { ClinicGroup } from './clinicStage';
import { greet } from './messages';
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

/**
 * The owner's page (`/platform-admin`): every clinic, where it is stuck, and changing its plan. The server decides who may
 * see it; this page only shows what it answers. It shows counts, never a patient's details, and keeps nothing on the device.
 */
export function PlatformAdminPage() {
  const search = useSearch({ strict: false }) as { clinic?: string; setup?: number };
  const navigate = useNavigate();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [tab, setTab] = useState<'home' | 'clinics' | 'people' | 'messages' | 'prices'>('home');
  const [group, setGroup] = useState<ClinicGroup>('all');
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
      const [home, all, people, checks, quiet] = await Promise.all([platformAdminService.home(), platformAdminService.clinics(), platformAdminService.peopleWithoutClinic(), platformAdminService.paymentChecks(), platformAdminService.quiet()]);
      const clinics = all.map((c) => ({ ...c, quiet: quiet.find((q) => q.id === c.id) }));
      next = { state: 'ready', home, clinics, people, checks, at: Date.now() };
    } catch (e) {
      next = e instanceof AdminAccessError ? { state: e.need === 'code' ? 'code' : 'refused' } : { state: 'failed', message: e instanceof Error ? e.message : String(e) };
    }
    if (live.current) setLoad(next);
  }, []);
  const settingUp = search.setup === 1;
  useEffect(() => {
    if (!settingUp) void refresh();
  }, [refresh, settingUp]);

  const open = (clinic?: string) => {
    void navigate({ to: '/platform-admin', search: clinic ? { clinic } : {} });
    window.scrollTo(0, 0);
  };
  const clinic = load.state === 'ready' ? load.clinics.find((c) => c.id === search.clinic) : undefined;

  const tabs = load.state === 'ready' && (
    <div role="group" aria-label="View" className={segGroup}>
      <button type="button" aria-pressed={tab === 'home'} className={segBtn(tab === 'home')} onClick={() => setTab('home')}>
        Home
      </button>
      <button type="button" aria-pressed={tab === 'clinics'} className={segBtn(tab === 'clinics')} onClick={() => setTab('clinics')}>
        Clinics
      </button>
      <button type="button" aria-pressed={tab === 'people'} className={segBtn(tab === 'people')} onClick={() => setTab('people')}>
        No clinic ({load.people.length})
      </button>
      <button type="button" aria-pressed={tab === 'messages'} className={segBtn(tab === 'messages')} onClick={() => setTab('messages')}>
        Messages
      </button>
      <button type="button" aria-pressed={tab === 'prices'} className={segBtn(tab === 'prices')} onClick={() => setTab('prices')}>
        Prices
      </button>
    </div>
  );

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
          <ClinicPage key={clinic.id} clinic={clinic} checks={load.checks.filter((c) => c.clinicId === clinic.id)} now={load.at} onBack={() => open()} onChanged={refresh} />
        ) : (
          <>
            {/* Five views do not fit a narrow phone side by side. */}
            <div className="max-w-full overflow-x-auto whitespace-nowrap">{tabs}</div>
            {(tab === 'home' || tab === 'clinics') && <PaymentChecks checks={load.checks} now={load.at} onAnswered={refresh} onOpen={open} />}
            {tab === 'home' && (
              <AdminHome
                home={load.home}
                clinics={load.clinics}
                now={load.at}
                onOpen={open}
                onGroup={(g) => {
                  setGroup(g);
                  setTab('clinics');
                }}
              />
            )}
            {/* Kept while the other view is open, so a search or filter is still there on return. */}
            <div hidden={tab !== 'clinics'}>
              <ClinicList clinics={load.clinics} now={load.at} group={group} onGroup={setGroup} onOpen={open} />
            </div>
            {tab === 'prices' && <PricesPage />}
            {tab === 'messages' && <MessagesPage clinics={load.clinics} now={load.at} />}
            {tab === 'people' && <People people={load.people} now={load.at} />}
          </>
        )}
      </main>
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
