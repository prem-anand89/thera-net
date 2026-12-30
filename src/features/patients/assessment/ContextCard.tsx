import { Button } from '@/components/Button';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { athleteLine, type AthleteProfile } from '@/domain/athleteProfile';
import { isAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { packKey, unlockedPacks, type PacksPatient, type UnlockedPack } from '@/domain/sports/packs';
import { useUndoRemove } from './AssessmentRefinements';

const WHY_MAX = 70;

function shortWhy(payload: AssessmentPayloadV14): string {
  const raw = (payload.chiefComplaint?.presentingProblem || payload.impression?.workingDiagnosis || '').trim();
  const oneLine = raw.replace(/\s+/g, ' ');
  return oneLine.length > WHY_MAX ? `${oneLine.slice(0, WHY_MAX - 1).trimEnd()}…` : oneLine;
}

/** "Football · State · Winger · R leg" */
function athleteChipText(profile: AthleteProfile): string {
  const leg = profile.legDominance === 'right' ? 'R leg' : profile.legDominance === 'left' ? 'L leg' : profile.legDominance === 'both' ? 'Both legs' : '';
  return [athleteLine(profile), leg].filter(Boolean).join(' · ');
}

/** Reasons that add nothing the label does not already say are left off the chip (they stay in the tooltip). */
const QUIET_REASONS = new Set(['From the complaint', 'Athlete profile']);

/**
 * The Context card at the top of every assessment (sports spec section 3): why today, plus one chip per unlocked
 * pack saying where it came from. Renders nothing when no pack is unlocked, so a general physio sees no change.
 */
export function ContextCard({
  payload,
  patient,
  previous,
  onChange,
  readOnly,
  onAttachPathway,
}: {
  payload: AssessmentPayloadV14;
  patient: (PacksPatient & { athleteProfile?: AthleteProfile | null }) | null | undefined;
  previous?: AssessmentPayloadV14 | null;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Opens the attach sheet: tapping a suggested pathway chip, or "Edit" on an attached one. */
  onAttachPathway?: () => void;
}) {
  const notifyRemove = useUndoRemove();
  // Sports switched off: nothing new is offered, but a patient already on a pathway keeps the card.
  if (!isAclPathwayEnabled() && !payload.pathway) return null;
  const packs = unlockedPacks(payload, patient, previous);
  if (packs.length === 0) return null;

  const profile = patient?.athleteProfile ?? null;
  const why = shortWhy(payload);

  function setLsiTarget(target: 90 | 95) {
    onChange((prev) => (prev.pathway ? { ...prev, pathway: { ...prev.pathway, lsiTarget: target } } : prev));
  }

  function dismiss(pack: UnlockedPack, label: string) {
    const key = packKey(pack);
    onChange((prev) => {
      const cur = prev.packsDismissed ?? [];
      return cur.includes(key) ? prev : { ...prev, packsDismissed: [...cur, key] };
    });
    notifyRemove(label, () => {
      onChange((prev) => {
        const next = (prev.packsDismissed ?? []).filter((k) => k !== key);
        const { packsDismissed: _old, ...rest } = prev;
        void _old;
        return next.length ? { ...rest, packsDismissed: next } : rest;
      });
    });
  }

  return (
    <div
      data-testid="context-card"
      className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
    >
      {why && (
        <p className="text-sm text-[var(--ink)]">
          <span className="font-semibold text-[var(--muted)]">Why today:</span> {why}
        </p>
      )}
      <ul className="flex flex-wrap items-center gap-1.5" aria-label="Unlocked packs">
        {packs.map((pack) => {
          const isAthlete = pack.id === 'sport' && profile;
          const label = isAthlete ? athleteChipText(profile) : pack.label;
          const note = pack.suggested ? 'suggested' : QUIET_REASONS.has(pack.reason) ? null : pack.reason;
          const acceptable = pack.id === 'pathway' && pack.suggested && !readOnly && Boolean(onAttachPathway);
          const editable = pack.id === 'pathway' && !pack.suggested && !readOnly && Boolean(onAttachPathway);
          // An attached pathway is changed with Edit; the check-up is turned off with "There is a problem".
          const removable = !readOnly && !(pack.id === 'checkup' || (pack.id === 'pathway' && !pack.suggested));
          const body = (
            <>
              <span>{label}</span>
              {note && <span className="font-normal opacity-75"> · {note}</span>}
            </>
          );
          const chipCls =
            'inline-flex min-h-8 items-center rounded-full border px-2.5 py-1 text-label font-medium';
          const tone = pack.suggested
            ? 'border-dashed border-[var(--teal)] bg-[var(--surface)] text-[var(--teal-strong)]'
            : 'border-transparent bg-[var(--teal-mist)] text-[var(--teal-strong)]';
          return (
            <li key={packKey(pack)} data-testid={`context-chip-${packKey(pack)}`} className="inline-flex items-center">
              <span className={`${chipCls} ${tone} gap-1`} title={pack.reason}>
                {acceptable ? (
                  <Button
                    type="button"
                    onClick={onAttachPathway}
                    aria-label={`Use ${label}`}
                    className="min-h-6 text-left"
                  >
                    {body}
                  </Button>
                ) : (
                  <span>{body}</span>
                )}
                {editable && (
                  <Button
                    type="button"
                    aria-label="Edit the pathway"
                    onClick={onAttachPathway}
                    className="min-h-6 px-1 text-caption underline"
                  >
                    Edit
                  </Button>
                )}
                {pack.id === 'pathway' && !pack.suggested && payload.pathway && (
                  <Button
                    type="button"
                    disabled={readOnly}
                    aria-pressed={payload.pathway.lsiTarget === 95}
                    aria-label="Return-to-sport LSI target 95%"
                    title="Return-to-sport target for hop and strength symmetry"
                    onClick={() => setLsiTarget(payload.pathway?.lsiTarget === 95 ? 90 : 95)}
                    className={`min-h-6 pointer-coarse:min-h-7 rounded-full border px-2 text-caption ${
                      payload.pathway.lsiTarget === 95
                        ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                        : 'border-[var(--teal)] bg-[var(--surface)] text-[var(--teal-strong)]'
                    }`}
                  >
                    {payload.pathway.lsiTarget === 95 ? 'RTS target 95%' : 'RTS target 90% · 95% for pivoting/competitive'}
                  </Button>
                )}
                {removable && (
                  <Button
                    type="button"
                    aria-label={`Remove ${label}`}
                    onClick={() => dismiss(pack, label)}
                    className="-mr-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded-full hover:bg-[var(--teal-light)]"
                  >
                    ✕
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
