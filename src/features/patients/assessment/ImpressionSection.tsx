import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { diagnosisChips } from '@/domain/assessment/diagnosisSuggestions';
import { keyFindings } from '@/domain/assessment/keyFindings';
import { formatDateDM } from '@/domain/fiscalYear';
import { readFm } from '@/domain/fm/fmPayload';
import { fmSummaryLine } from '@/domain/fm/fmPrint';
import type { AssessmentPayloadV14, ImpressionV14, RegionKey } from '@/domain/assessment/payload';
import { TEMPLATE_LABEL } from '@/domain/assessment/sentences/impression';
import { safetyAlerts } from '@/domain/assessment/safetyAlerts';
import { toneClasses } from './assessmentColours';
import {
  assessmentInputCls,
  Block,
  ChipButton,
  FieldRow,
  InlinePlusToggle,
  revealChipSmCls,
  SegmentedChoice,
} from './AssessmentControls';
import { useUndoRemove } from './AssessmentRefinements';
import { extractPostureFindings, formatMovementFaults } from './objectiveCatalogs';
import type { AssessmentSectionKey } from './useAssessmentEditor';

const IRRITABILITY_OPTIONS = [
  { key: 'Low' as const, label: 'Low', tone: 'clear' as const },
  { key: 'Moderate' as const, label: 'Moderate', tone: 'caution' as const },
  { key: 'High' as const, label: 'High', tone: 'concern' as const },
] as const;

const PROGNOSIS_OPTIONS = [
  { key: 'Favorable' as const, label: 'Favourable', tone: 'clear' as const },
  { key: 'Guarded' as const, label: 'Guarded', tone: 'caution' as const },
  { key: 'Poor' as const, label: 'Poor', tone: 'concern' as const },
] as const;

const REGION_DIAGNOSIS_PLACEHOLDER: Readonly<Record<RegionKey, string>> = {
  Knee: 'e.g. Patellofemoral pain',
  'Lumbar Spine': 'e.g. Non-specific low back pain',
  Shoulder: 'e.g. Subacromial pain',
  'Cervical Spine': 'e.g. Mechanical neck pain',
  'Thoracic Spine': 'e.g. Thoracic facet joint pain',
  Hip: 'e.g. Greater trochanteric pain syndrome',
  Elbow: 'e.g. Lateral epicondylalgia',
  'Wrist / Hand': 'e.g. De Quervain tenosynovitis',
  'Ankle / Foot': 'e.g. Lateral ankle sprain',
  'Head / Face': 'e.g. Temporomandibular joint dysfunction',
};

const DEFAULT_DIAGNOSIS_PLACEHOLDER = 'e.g. Patellofemoral pain';

function displayPrognosis(p: NonNullable<ImpressionV14['prognosis']>): string {
  return p === 'Favorable' ? 'Favourable' : p;
}

function hasAnyImpressionData(imp?: ImpressionV14): boolean {
  if (!imp) return false;
  return Boolean(
    imp.workingDiagnosis?.trim() ||
    imp.irritability ||
    imp.prognosis ||
    imp.precautions?.trim() ||
    imp.reasoning?.trim()
  );
}

export function ImpressionSection({
  payload,
  previous,
  previousDate,
  onChange,
  readOnly,
  onJump,
}: {
  payload: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  /** YYYY-MM-DD the previous assessment was saved; shown in the "last (12 Oct):" lines. */
  previousDate?: string | null;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  onJump?: (key: AssessmentSectionKey) => void;
}) {
  const imp = payload.impression;
  const notifyUndo = useUndoRemove();
  const [showPrecautions, setShowPrecautions] = useState(() => Boolean(imp?.precautions?.trim()));
  const [showReasoning, setShowReasoning] = useState(() => Boolean(imp?.reasoning?.trim()));
  const precautionsRef = useRef<HTMLTextAreaElement>(null);

  const findings = useMemo(() => keyFindings(payload), [payload]);
  const observedLine = useMemo(() => {
    const posture = extractPostureFindings(payload.objective);
    const faults = formatMovementFaults(payload.objective.functionalScreen);
    return [posture.length ? posture.join(', ') : '', faults].filter(Boolean).join(' · ');
  }, [payload.objective]);
  // The shared alerts rule, without the precaution itself (Claude review: one list for header, rail, print and here).
  const safetyReminderItems = useMemo(
    () => safetyAlerts(payload, { includePrecaution: false }).map((a) => `${a.label} — ${a.text}`),
    [payload]
  );

  const templateLabel = payload.template?.id ? TEMPLATE_LABEL[payload.template.id] : '';
  const suggestedDiagnoses = useMemo(() => diagnosisChips(payload), [payload]);
  const diagnosisPlaceholder = payload.chiefComplaint.anatomicalRegion
    ? REGION_DIAGNOSIS_PLACEHOLDER[payload.chiefComplaint.anatomicalRegion]
    : DEFAULT_DIAGNOSIS_PLACEHOLDER;

  const precautionsOpen = readOnly ? Boolean(imp?.precautions?.trim()) : showPrecautions;
  const reasoningOpen = readOnly ? Boolean(imp?.reasoning?.trim()) : showReasoning;

  // Auto-grow Precautions textarea between 2 and ~6 rows (fallback for browsers without CSS field-sizing).
  useEffect(() => {
    const el = precautionsRef.current;
    if (!el || !precautionsOpen) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
    }
  }, [imp?.precautions, precautionsOpen]);

  const prevImp = previous?.impression;
  const showPreviousBanner = !readOnly && Boolean(prevImp?.workingDiagnosis?.trim());
  const previousSummary = useMemo(() => {
    if (!prevImp?.workingDiagnosis?.trim()) return '';
    return [
      prevImp.workingDiagnosis.trim(),
      prevImp.irritability ? `${prevImp.irritability} irritability` : '',
      prevImp.prognosis ? `${displayPrognosis(prevImp.prognosis)} prognosis` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }, [prevImp]);

  const carryPatch = useMemo<Partial<ImpressionV14>>(() => {
    if (!prevImp?.workingDiagnosis?.trim()) return {};
    const patch: Partial<ImpressionV14> = {};
    if (!imp?.workingDiagnosis?.trim() && prevImp.workingDiagnosis.trim()) {
      patch.workingDiagnosis = prevImp.workingDiagnosis.trim();
    }
    if (!imp?.irritability && prevImp.irritability) {
      patch.irritability = prevImp.irritability;
    }
    if (!imp?.prognosis && prevImp.prognosis) {
      patch.prognosis = prevImp.prognosis;
    }
    // Only what the "Previous:" line shows. Precautions are often time-limited ("for 2 weeks") and reasoning belongs
    // to the old exam, so neither is copied (Claude review, 2026-11-26).
    return patch;
  }, [prevImp, imp]);

  // "last:" lines: last time's value shown under an EMPTY field, never copied in until Keep is tapped.
  const lastWhen = previousDate ? ` (${formatDateDM(previousDate)})` : '';
  const lastDiagnosis =
    !readOnly && !imp?.workingDiagnosis?.trim() ? (prevImp?.workingDiagnosis?.trim() ?? '') : '';
  const lastPrecautions =
    !readOnly && !imp?.precautions?.trim() ? (prevImp?.precautions?.trim() ?? '') : '';

  const canCarryForward = Object.keys(carryPatch).length > 0;

  function patchImpression(patch: Partial<ImpressionV14>) {
    onChange((prev) => {
      const next: ImpressionV14 = { ...prev.impression, ...patch };
      if (!next.workingDiagnosis?.trim()) delete next.workingDiagnosis;
      if (!next.irritability) delete next.irritability;
      if (!next.prognosis) delete next.prognosis;
      if (!next.precautions?.trim()) delete next.precautions;
      if (!next.reasoning?.trim()) delete next.reasoning;
      return {
        ...prev,
        impression: hasAnyImpressionData(next) ? next : undefined,
      };
    });
  }

  function handleCarryForward() {
    if (!canCarryForward) return;
    const carriedKeys = Object.keys(carryPatch) as (keyof ImpressionV14)[];
    patchImpression(carryPatch);

    notifyUndo(
      'the previous impression',
      () => {
        const revertPatch: Partial<ImpressionV14> = {};
        for (const k of carriedKeys) {
          revertPatch[k] = undefined;
        }
        patchImpression(revertPatch);
      },
      'Carried forward'
    );
  }

  const fmLine = fmSummaryLine(readFm(payload));
  const showSummaryCard = findings.length > 0 || Boolean(observedLine) || Boolean(fmLine);

  return (
    <div>
      {/* Plain read-only summary at the top of the section: Key findings + Observed */}
      {showSummaryCard && (
        <div data-testid="impression-summary-card" className="pb-2">
          {findings.length > 0 && (
            <div
              data-testid="impression-key-findings"
              className="flex flex-wrap items-center gap-1.5 py-1.5"
            >
              <span className="text-hint font-semibold uppercase tracking-wide text-[var(--muted)]">
                Key findings
              </span>
              {findings.slice(0, 12).map((f, i) => {
                const isTest = f.kind === 'test';
                return (
                  <Button
                    key={`${f.kind}-${i}`}
                    type="button"
                    data-tone={isTest ? 'concern' : undefined}
                    onClick={() => onJump?.(f.kind === 'subj' ? 'chiefComplaint' : 'objective')}
                    title="Jump to where this was entered"
                    className={`font-num rounded-full border px-2 py-0.5 text-hint font-medium tabular-nums transition-colors ${
                      isTest
                        ? toneClasses('concern', true)
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]'
                    }`}
                  >
                    {f.text}
                  </Button>
                );
              })}
              {findings.length > 12 && (
                <span className="text-hint text-[var(--muted)]">+{findings.length - 12} more</span>
              )}
            </div>
          )}

          {fmLine && (
            <div
              data-testid="impression-fm"
              className={
                findings.length > 0 || observedLine
                  ? 'border-t border-[var(--border)]/55 pt-1.5'
                  : 'py-1'
              }
            >
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-0.5 text-xs">
                <span className="text-hint font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Fascial Manipulation
                </span>
                <span className="text-[var(--ink)]">{fmLine.replace(/^FM: /, '')}</span>
              </div>
            </div>
          )}

          {observedLine && (
            <div
              className={findings.length > 0 ? 'border-t border-[var(--border)]/55 pt-1.5' : 'py-1'}
            >
              <Button
                type="button"
                data-testid="impression-observed"
                onClick={() => onJump?.('objective')}
                title="Jump to Objective"
                className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 py-0.5 text-left text-xs transition-colors hover:text-[var(--teal-strong)]"
              >
                <span className="text-hint font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Observed
                </span>
                <span className="text-[var(--ink)]">{observedLine}</span>
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Previous impression on re-assessment (plain row, no box) */}
      {showPreviousBanner && (
        <div
          data-testid="impression-previous"
          className={`flex flex-wrap items-center justify-between gap-2 pb-2 text-xs ${
            showSummaryCard ? 'border-t border-[var(--border)]/55 pt-2' : 'pt-0.5'
          }`}
        >
          <span className="min-w-0 flex-1 text-[var(--ink)]">
            <span className="font-semibold text-[var(--muted)]">Previous: </span>
            {previousSummary}
          </span>
          <Button
            type="button"
            disabled={!canCarryForward}
            onClick={handleCarryForward}
            className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--teal-strong)] transition-colors hover:border-[var(--teal)] disabled:opacity-50"
          >
            Carry forward
          </Button>
        </div>
      )}

      {/* Block 1: Working impression */}
      <Block title="Working impression" testId="impression-block-working">
        <FieldRow
          label="Working diagnosis"
          htmlFor="imp-working-diagnosis"
          action={
            templateLabel ? (
              <span
                data-testid="impression-template-badge"
                className="inline-flex items-center rounded-full border border-[var(--teal)]/35 bg-[var(--teal-light)] px-2 py-0.5 text-hint font-medium text-[var(--teal-strong)]"
              >
                {templateLabel}
              </span>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-1.5">
            <input
              id="imp-working-diagnosis"
              type="text"
              disabled={readOnly}
              value={imp?.workingDiagnosis ?? ''}
              onChange={(e) => patchImpression({ workingDiagnosis: e.target.value || undefined })}
              placeholder={diagnosisPlaceholder}
              className={assessmentInputCls}
            />
            {lastDiagnosis && (
              <p
                data-testid="impression-last-diagnosis"
                className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]"
              >
                <span>
                  last{lastWhen}: {lastDiagnosis}
                </span>
                <Button
                  type="button"
                  onClick={() => patchImpression({ workingDiagnosis: lastDiagnosis })}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold text-[var(--teal-strong)] hover:border-[var(--teal)]"
                >
                  Keep
                </Button>
              </p>
            )}
            {!readOnly && templateLabel && !imp?.workingDiagnosis?.trim() && (
              <div>
                <ChipButton
                  selected={false}
                  dashed
                  onClick={() => patchImpression({ workingDiagnosis: templateLabel })}
                >
                  Use as working diagnosis: {templateLabel}
                </ChipButton>
              </div>
            )}
            {!readOnly &&
              !templateLabel &&
              !imp?.workingDiagnosis?.trim() &&
              suggestedDiagnoses.length > 0 && (
                <div
                  data-testid="impression-diagnosis-chips"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {suggestedDiagnoses.map((diag) => (
                    <Button
                      key={diag}
                      type="button"
                      onClick={() => patchImpression({ workingDiagnosis: diag })}
                      className={revealChipSmCls}
                    >
                      {diag}
                    </Button>
                  ))}
                </div>
              )}
          </div>
        </FieldRow>

        <div
          data-testid="impression-qualifiers-row"
          className="!mt-0 grid grid-cols-1 divide-y divide-[var(--border)]/55 border-t border-[var(--border)]/55 tab:grid-cols-2 tab:divide-y-0 tab:gap-x-6 tab:py-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 py-2 tab:flex-col tab:items-start tab:gap-1.5 tab:py-0">
            <span className="text-label font-semibold text-[var(--ink)] tab:font-medium tab:text-[var(--muted)]">
              Irritability
            </span>
            <SegmentedChoice
              ariaLabel="Irritability"
              disabled={readOnly}
              value={imp?.irritability}
              options={IRRITABILITY_OPTIONS}
              onChange={(irritability) => patchImpression({ irritability })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 py-2 tab:flex-col tab:items-start tab:gap-1.5 tab:py-0">
            <span className="text-label font-semibold text-[var(--ink)] tab:font-medium tab:text-[var(--muted)]">
              Prognosis
            </span>
            <SegmentedChoice
              ariaLabel="Prognosis"
              disabled={readOnly}
              value={imp?.prognosis}
              options={PROGNOSIS_OPTIONS}
              onChange={(prognosis) => patchImpression({ prognosis })}
            />
          </div>
        </div>
      </Block>

      {/* Block 2: Precautions */}
      <Block title="Precautions" testId="impression-block-precautions">
        {precautionsOpen ? (
          <FieldRow label="Precautions / contraindications" htmlFor="imp-precautions">
            <div className="flex flex-col gap-2">
              {!readOnly && (
                <div>
                  <InlinePlusToggle
                    open
                    label="Precautions"
                    count={imp?.precautions?.trim() ? 1 : 0}
                    onToggle={() => setShowPrecautions(false)}
                  />
                </div>
              )}
              {safetyReminderItems.length > 0 && (
                <p
                  data-testid="impression-safety-reminder"
                  className="border-l-2 border-[var(--amber)] pl-2.5 text-xs text-[var(--amber-strong)]"
                >
                  <span className="font-semibold">Already noted: </span>
                  {safetyReminderItems.join(' · ')}
                </p>
              )}
              {lastPrecautions && (
                <p
                  data-testid="impression-last-precautions"
                  className="flex flex-wrap items-center gap-1.5 border-l-2 border-[var(--amber)] pl-2.5 text-xs font-semibold text-[var(--amber-strong)]"
                >
                  <span>
                    last{lastWhen}: {lastPrecautions}
                  </span>
                  <Button
                    type="button"
                    onClick={() => {
                      patchImpression({ precautions: lastPrecautions });
                      setShowPrecautions(true);
                    }}
                    className="rounded-full border border-[var(--amber)] bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold text-[var(--amber-strong)] hover:bg-[var(--amber-light)]"
                  >
                    Keep
                  </Button>
                </p>
              )}
              <textarea
                ref={precautionsRef}
                id="imp-precautions"
                rows={2}
                disabled={readOnly}
                value={imp?.precautions ?? ''}
                onChange={(e) => patchImpression({ precautions: e.target.value || undefined })}
                placeholder="e.g. Avoid deep loaded flexion; monitor for neuro signs"
                className={`${assessmentInputCls} max-w-[75ch] field-sizing-content min-h-[3.25rem] max-h-36 resize-none overflow-y-auto`}
              />
            </div>
          </FieldRow>
        ) : (
          <FieldRow label="Precautions / contraindications">
            {!readOnly ? (
              <div className="flex flex-col gap-1.5">
                <InlinePlusToggle
                  open={false}
                  label="Precautions"
                  count={imp?.precautions?.trim() ? 1 : 0}
                  onToggle={() => setShowPrecautions(true)}
                />
                {lastPrecautions && (
                  <p
                    data-testid="impression-last-precautions"
                    className="flex flex-wrap items-center gap-1.5 border-l-2 border-[var(--amber)] pl-2.5 text-xs font-semibold text-[var(--amber-strong)]"
                  >
                    <span>
                      last{lastWhen}: {lastPrecautions}
                    </span>
                    <Button
                      type="button"
                      onClick={() => {
                        patchImpression({ precautions: lastPrecautions });
                        setShowPrecautions(true);
                      }}
                      className="rounded-full border border-[var(--amber)] bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold text-[var(--amber-strong)] hover:bg-[var(--amber-light)]"
                    >
                      Keep
                    </Button>
                  </p>
                )}
              </div>
            ) : (
              <span className="text-xs text-[var(--muted)]">None recorded</span>
            )}
          </FieldRow>
        )}
      </Block>

      {/* Block 3: Reasoning (keeps content behind its existing "+") */}
      <Block title="Reasoning" testId="impression-block-reasoning">
        {reasoningOpen ? (
          <FieldRow label="Reasoning & differential" htmlFor="imp-reasoning">
            <div className="flex flex-col gap-2">
              {!readOnly && (
                <div>
                  <InlinePlusToggle
                    open
                    label="Reasoning & differential"
                    count={imp?.reasoning?.trim() ? 1 : 0}
                    onToggle={() => setShowReasoning(false)}
                  />
                </div>
              )}
              <textarea
                id="imp-reasoning"
                rows={3}
                disabled={readOnly}
                value={imp?.reasoning ?? ''}
                onChange={(e) => patchImpression({ reasoning: e.target.value || undefined })}
                placeholder="e.g. Joint-line tenderness and morning stiffness favour OA; r/o meniscal tear"
                className={`${assessmentInputCls} max-w-[75ch]`}
              />
            </div>
          </FieldRow>
        ) : (
          <FieldRow label="Reasoning & differential">
            {!readOnly ? (
              <InlinePlusToggle
                open={false}
                label="Reasoning & differential"
                count={imp?.reasoning?.trim() ? 1 : 0}
                onToggle={() => setShowReasoning(true)}
              />
            ) : (
              <span className="text-xs text-[var(--muted)]">None recorded</span>
            )}
          </FieldRow>
        )}
      </Block>
    </div>
  );
}
