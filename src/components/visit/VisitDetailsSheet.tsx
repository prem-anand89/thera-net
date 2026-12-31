import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { dashboardService, repos, visitService } from '@/services';
import { btnPrimary, btnSecondary, Field, inputCls, SheetDialog } from '@/components/ui';
import { toFriendlyMessage } from '@/lib/errors';
import { formatDateDMOrYear } from '@/domain/fiscalYear';
import { rankTreatmentsByUsage } from '@/domain/treatmentUsage';
import { knownConditions, visitsBefore } from '@/domain/visitDetails';
import type { Patient, TreatmentItem, UUID, Visit } from '@/domain/types';
import { treatmentsDisplayText } from './formatters';

const SHOWN = 8;
const dashedChip =
  'inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-left text-xs font-medium text-[var(--teal)] transition-colors hover:border-[var(--teal)]';

/**
 * Condition and treatments of one logged visit, and nothing else: for the therapist to complete a visit the front desk
 * logged without them, where Edit visit is the whole form with the bill. Works on a billed visit too (neither is billing).
 */
export function VisitDetailsSheet({ visitId, onClose }: { visitId: UUID; onClose: () => void }) {
  const clinic = useClinic();
  const loaded = useLiveQuery(async () => {
    const visit = await repos.visits.get(visitId);
    if (!visit) return null;
    const [patient, visits, catalog, usage] = await Promise.all([
      repos.patients.get(visit.patientId),
      repos.visits.list({ clinicId: clinic.id, patientId: visit.patientId }),
      repos.treatmentCatalog.list(clinic.id, true),
      dashboardService.treatmentUsageCounts(clinic.id),
    ]);
    const ranked = rankTreatmentsByUsage(catalog.filter((t) => t.active), usage);
    return { visit, patient, visits, catalog, ordered: [...ranked.frequent, ...ranked.rest] };
  }, [clinic.id, visitId]);

  if (!loaded) return null;
  return <DetailsForm key={visitId} {...loaded} onClose={onClose} />;
}

function DetailsForm({
  visit,
  patient,
  visits,
  catalog,
  ordered,
  onClose,
}: {
  visit: Visit;
  patient: Patient | undefined;
  visits: Visit[];
  catalog: TreatmentItem[];
  ordered: TreatmentItem[];
  onClose: () => void;
}) {
  const { conditions, last, lastText } = useMemo(() => {
    const before = visitsBefore(visit, visits);
    const treated = before.find((v) => (v.treatmentIds ?? []).length > 0 || v.treatmentNotes?.trim());
    const nameOf = new Map(catalog.map((t) => [t.id, t.name]));
    return {
      conditions: knownConditions([visit.condition, patient?.primaryCondition, ...before.map((v) => v.condition)]),
      last: treated,
      lastText: treated
        ? treatmentsDisplayText(
          (treated.treatmentIds ?? []).map((id) => nameOf.get(id)).filter((n): n is string => Boolean(n)),
          treated.treatmentNotes
        )
        : '',
    };
  }, [visit, visits, patient, catalog]);

  const [condition, setCondition] = useState(visit.condition?.trim() || conditions[0] || '');
  const [typing, setTyping] = useState(conditions.length === 0);
  const [treatmentIds, setTreatmentIds] = useState<UUID[]>(visit.treatmentIds ?? []);
  const [other, setOther] = useState(visit.treatmentNotes ?? '');
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chips = showAll ? ordered : ordered.filter((t, i) => i < SHOWN || treatmentIds.includes(t.id));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const current = await repos.visits.get(visit.id);
      if (!current || current.deleted) throw new Error('This visit was deleted.');
      await visitService.updateBilling(visit.id, {
        condition: condition.trim() || null,
        treatmentIds,
        treatmentNotes: other.trim() || null,
      });
      onClose();
    } catch (e) {
      setError(toFriendlyMessage(e));
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      title={patient?.name ?? 'Visit'}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-[var(--muted)]">Visit on {formatDateDMOrYear(visit.visitDate)}. The bill and payment stay as they are.</p>

        <div role="group" aria-label="Condition">
          <span className="mb-1 block text-xs font-medium text-[var(--muted)]">Condition</span>
          {typing ? (
            <input
              className={inputCls}
              aria-label="Condition for this visit"
              placeholder="e.g. Knee pain"
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
            />
          ) : (
            <div className="chip-row">
              {conditions.map((c) => {
                const on = condition === c;
                return (
                  <button key={c} type="button" aria-pressed={on} className={`toggle-chip ${on ? 'on' : ''}`} onClick={() => setCondition(on ? '' : c)}>
                    {c}
                  </button>
                );
              })}
              <button
                type="button"
                className={dashedChip}
                onClick={() => {
                  setTyping(true);
                  setCondition('');
                }}
              >
                + Other
              </button>
            </div>
          )}
        </div>

        <div role="group" aria-label="Treatments" className="space-y-2">
          <span className="block text-xs font-medium text-[var(--muted)]">Treatments</span>
          {last && (
            <button
              type="button"
              className={dashedChip}
              onClick={() => {
                setTreatmentIds(last.treatmentIds ?? []);
                if (last.treatmentNotes) setOther(last.treatmentNotes);
              }}
            >
              <span className="line-clamp-2">↺ Same as last visit: {lastText}</span>
            </button>
          )}
          <div className="chip-row">
            {chips.map((t) => {
              const on = treatmentIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  className={`toggle-chip ${on ? 'on' : ''}`}
                  onClick={() => setTreatmentIds(on ? treatmentIds.filter((id) => id !== t.id) : [...treatmentIds, t.id])}
                >
                  {t.name}
                </button>
              );
            })}
            {ordered.length > chips.length && (
              <button type="button" className={dashedChip} onClick={() => setShowAll(true)}>
                + {ordered.length - chips.length} more
              </button>
            )}
          </div>
          <Field label="Anything else">
            <input className={inputCls} placeholder="Not in the list" value={other} onChange={(e) => setOther(e.target.value)} />
          </Field>
        </div>
      </div>
    </SheetDialog>
  );
}
