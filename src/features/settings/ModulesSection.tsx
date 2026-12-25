import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { ConfirmDialog, LoadingRows, Pill, pillAccent, pillNeutral, SectionCard } from '@/components/ui';
import { CLINIC_MODULES, canTurnOff, moduleState, moduleSwitchPatch, planAllows, type ClinicModule, type SwitchModuleKey } from '@/domain/modules';
import { planAndAbove } from '@/domain/plans';
import { PlanLock } from '@/components/PlanLock';
import { toFriendlyMessage } from '@/lib/errors';
import { repos } from '@/services';
import { moduleRowId } from './sections';
import { SAVED_NOTE_MS, SavedIndicator, SwitchControl } from './settingsShared';

const GROUPS = [
  { key: 'clinical', title: 'Clinical' },
  { key: 'running', title: 'Running the clinic' },
] as const;

type OffQuestion = { key: SwitchModuleKey; title: string; message: string };

/** What to ask before hiding something the whole team uses. null: nothing to ask, so the switch just turns off. */
async function questionBeforeOff(key: SwitchModuleKey, clinicId: string): Promise<OffQuestion | null> {
  if (key === 'hr') {
    return {
      key,
      title: 'Turn off HR & Expenses?',
      message: 'Leave, attendance and expenses will be hidden for your whole team. Records are kept.',
    };
  }
  if (key === 'inpatient') {
    const admitted = (await repos.admissions.listOpen(clinicId)).length;
    const now =
      admitted === 0
        ? ''
        : admitted === 1
          ? '1 patient is admitted now. You can still discharge them from their own page. '
          : `${admitted} patients are admitted now. You can still discharge them from their own page. `;
    return { key, title: 'Turn off Inpatient?', message: `${now}No one new can be admitted. Saved admissions are kept.` };
  }
  return null;
}

/**
 * Settings › Modules: every whole feature a clinic can turn on, from `CLINIC_MODULES`. A switch saves straight away on
 * the latest saved clinic, so another card's change is not overwritten. Turning off what the team works with asks first.
 */
export function ModulesSection({
  onOpen,
}: {
  /** Opens a module's own settings. */
  onOpen: (settings: NonNullable<ClinicModule['settings']>) => void;
}) {
  const clinic = useClinic();
  const { can, planPending } = useEntitlements(clinic.id);
  const [busy, setBusy] = useState(false);
  const [savedKey, setSavedKey] = useState<SwitchModuleKey | null>(null);
  const [justOff, setJustOff] = useState<SwitchModuleKey | null>(null);
  const [problem, setProblem] = useState<{ key: SwitchModuleKey; message: string } | null>(null);
  const [question, setQuestion] = useState<OffQuestion | null>(null);

  useEffect(() => {
    if (!savedKey) return;
    const timer = setTimeout(() => setSavedKey(null), SAVED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [savedKey]);

  /** Runs one change at a time and puts anything that goes wrong on that module's row. */
  async function run(key: SwitchModuleKey, work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    setSavedKey(null);
    try {
      await work();
    } catch (e) {
      setProblem({ key, message: toFriendlyMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  const save = (key: SwitchModuleKey, next: boolean) =>
    run(key, async () => {
      const current = await repos.clinics.get(clinic.id);
      if (!current) throw new Error('Clinic not found');
      await repos.clinics.put({ ...current, ...moduleSwitchPatch(key, current, next), updatedAt: new Date().toISOString() });
      setSavedKey(key);
      setJustOff(next ? null : key);
    });

  async function change(key: SwitchModuleKey, next: boolean) {
    if (next) return save(key, true);
    let ask: OffQuestion | null = null;
    let failed = true;
    await run(key, async () => {
      ask = await questionBeforeOff(key, clinic.id);
      failed = false;
    });
    if (failed) return;
    if (ask) setQuestion(ask);
    else await save(key, false);
  }

  if (planPending) return <LoadingRows rows={2} label="Loading plan" />;

  const row = (m: ClinicModule) => {
    const state = moduleState(m, clinic, can);
    const inPlan = planAllows(m, can);
    const off = state === 'on' ? canTurnOff(m, clinic) : { ok: true };
    const { settings } = m;
    const planPill = m.feature && (
      <PlanLock ask={{ feature: m.feature }} className={pillNeutral} ariaLabel={`${m.name}: ${planAndAbove(m.feature)}. See what you get`}>
        {planAndAbove(m.feature)}
      </PlanLock>
    );
    const open = (label: string) =>
      settings && (
        <button type="button" className={pillAccent} aria-label={`${label}: ${m.name}`} onClick={() => onOpen(settings)}>
          {label}
        </button>
      );
    // The chip beside the control: what you can do next with this module.
    const chip =
      state === 'on' && !inPlan && m.control === 'switch'
        ? planPill
        : state === 'on'
          ? open('Settings')
          : state === 'off' && m.control === 'form'
            ? open('Set up')
            : null;
    const note = !off.ok ? off.reason : m.control === 'switch' && justOff === m.key && state !== 'on' ? m.offNote : null;
    return (
      <li key={m.key} id={moduleRowId(m.key)} aria-label={m.name} className="grid scroll-mt-24 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--ink)]">{m.name}</p>
          <p className="text-xs text-[var(--muted)]">{m.description}</p>
          {note && <p className="mt-1 text-xs text-[var(--ink)]">{note}</p>}
          {m.control === 'switch' && problem?.key === m.key && (
            <p role="alert" className="mt-1 text-xs text-[var(--rust)]">
              {problem.message}
            </p>
          )}
        </div>
        {/* On a phone the chip drops under the description, so the names keep their width. */}
        {chip && <div className="order-last sm:order-none sm:col-start-2">{chip}</div>}
        <div className="flex min-w-11 items-center justify-end gap-2 sm:col-start-3">
          {state === 'soon' ? (
            <Pill tone="slate">Coming soon</Pill>
          ) : state === 'plan' ? (
            planPill
          ) : m.control === 'switch' ? (
            <>
              <SavedIndicator show={savedKey === m.key} />
              <label className={`flex min-h-11 items-center ${busy || !off.ok ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}>
                <SwitchControl label={m.name} checked={state === 'on'} disabled={busy || !off.ok} onChange={(next) => void change(m.key, next)} />
              </label>
            </>
          ) : (
            <Pill tone={state === 'on' ? 'green' : 'slate'}>{state === 'on' ? 'On' : 'Off'}</Pill>
          )}
        </div>
      </li>
    );
  };

  return (
    <>
      {GROUPS.map((g) => (
        <SectionCard key={g.key} id={`settings-card-modules-${g.key}`} title={g.title}>
          <ul className="divide-y divide-[var(--border)]">{CLINIC_MODULES.filter((m) => m.group === g.key).map(row)}</ul>
        </SectionCard>
      ))}
      <ConfirmDialog
        open={question !== null}
        title={question?.title ?? ''}
        message={question?.message ?? ''}
        confirmLabel="Turn off"
        onCancel={() => setQuestion(null)}
        onConfirm={() => {
          const key = question?.key;
          setQuestion(null);
          if (key) void save(key, false);
        }}
      />
    </>
  );
}
