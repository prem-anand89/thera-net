import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import { SYSTEMIC_GROUPS } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14, ScreeningV14 } from '@/domain/assessment/payload';
import { isRedFlagActive, RED_FLAGS } from '@/domain/assessment/sentences/safety';
import { assessmentInputCls, FieldLabel, SegmentedChoice } from './AssessmentControls';
import { toneClasses } from './assessmentColours';

type DispositionAction = NonNullable<NonNullable<ScreeningV14['disposition']>['action']>;

const DISPOSITION_ACTIONS: readonly { key: DispositionAction; label: string }[] = [
  { key: 'Emergency escalation', label: 'Emergency' },
  { key: 'Urgent referral', label: 'Urgent referral' },
  { key: 'Routine referral', label: 'Routine referral' },
  { key: 'GP / specialist contact', label: 'GP / specialist' },
  { key: 'Monitor with safety-netting', label: 'Monitor' },
  { key: 'Other', label: 'Other' },
];

const YES_NO_OPTIONS = [
  { key: 'yes', label: 'Yes', tone: 'caution' as const },
  { key: 'no', label: 'No', tone: 'quiet' as const },
] as const;

const PREGNANCY_OPTIONS = [
  { key: 'No' as const, label: 'No', tone: 'quiet' as const },
  { key: 'Yes' as const, label: 'Yes', tone: 'caution' as const },
  { key: 'N/A' as const, label: 'N/A', tone: 'quiet' as const },
] as const;

const RED_FLAG_SYSTEMIC_LABELS: ReadonlySet<string> = new Set(
  SYSTEMIC_GROUPS.flatMap((g) => g.items.filter((i) => i.redFlag).map((i) => i.label)),
);

export function SafetySection({
  payload,
  onChange,
  readOnly,
  patientSex,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Patient sex from patient record ('M' hides Pregnancy status). */
  patientSex?: 'M' | 'F' | 'Other' | null;
}) {
  const s = payload.screening;
  const rfMap = s.redFlags;
  // When "No red flags — reviewed with patient" is active, pills fold to one line until reopened
  const [reopenedPills, setReopenedPills] = useState(false);

  const activeDefs = useMemo(
    () => RED_FLAGS.filter((def) => isRedFlagActive(payload, def, rfMap?.[def.id] ?? '')),
    [payload, rfMap],
  );

  const yesDefs = useMemo(
    () => activeDefs.filter((def) => rfMap?.[def.id] === 'Yes'),
    [activeDefs, rfMap],
  );
  const hasYes = yesDefs.length > 0;
  const allActiveAnswered =
    activeDefs.length > 0 && activeDefs.every((def) => Boolean(rfMap?.[def.id]));
  const hasUnanswered = activeDefs.some((def) => !rfMap?.[def.id]);

  const gateOn =
    !hasYes &&
    allActiveAnswered &&
    Boolean(payload.statements?.noRedFlagsReviewed || s.redFlagBulkNegative);

  const pillsVisible = !gateOn || reopenedPills;
  const showPregnancy = patientSex !== 'M';

  // Systemic red-flag symptoms noted in Chief Complaint (read-only reminder; never marks a red flag)
  const systemicRedFlags = (payload.chiefComplaint.systemicSymptoms ?? []).filter((sym) =>
    RED_FLAG_SYSTEMIC_LABELS.has(sym),
  );

  function updateScreening(
    updater: (cur: ScreeningV14) => ScreeningV14,
    statementsPatch?: Partial<NonNullable<AssessmentPayloadV14['statements']>>,
  ) {
    onChange((prev) => ({
      ...prev,
      screening: updater(prev.screening),
      ...(statementsPatch
        ? { statements: { ...prev.statements, ...statementsPatch } }
        : {}),
    }));
  }

  function handleGateToggle() {
    if (readOnly || hasYes) return;
    if (gateOn) {
      setReopenedPills(false);
      updateScreening(
        (cur) => ({
          ...cur,
          redFlags: undefined,
          redFlagBulkNegative: undefined,
        }),
        { noRedFlagsReviewed: undefined },
      );
      return;
    }
    const nextFlags: Record<string, 'Yes' | 'No'> = {};
    for (const def of activeDefs) nextFlags[def.id] = 'No';
    setReopenedPills(false);
    updateScreening(
      (cur) => ({
        ...cur,
        redFlags: nextFlags,
        redFlagBulkNegative: true,
      }),
      { noRedFlagsReviewed: true },
    );
  }

  function handlePillClick(id: string) {
    if (readOnly) return;
    const current = rfMap?.[id];
    if (current === 'Yes') {
      const othersNo = activeDefs.some((d) => d.id !== id && rfMap?.[d.id] === 'No');
      const nextFlags: Record<string, 'Yes' | 'No'> = { ...(rfMap ?? {}) };
      if (othersNo || s.redFlagBulkNegative) {
        nextFlags[id] = 'No';
      } else {
        delete nextFlags[id];
      }
      const remainingKeys = Object.keys(nextFlags);
      const stillHasYes = Object.values(nextFlags).includes('Yes');
      updateScreening(
        (cur) => ({
          ...cur,
          redFlags: remainingKeys.length ? nextFlags : undefined,
          redFlagBulkNegative: remainingKeys.length ? cur.redFlagBulkNegative : undefined,
          disposition: stillHasYes ? cur.disposition : undefined,
        }),
        !stillHasYes && remainingKeys.length === 0 ? { noRedFlagsReviewed: undefined } : undefined,
      );
      return;
    }

    const nextFlags: Record<string, 'Yes' | 'No'> = { ...(rfMap ?? {}), [id]: 'Yes' };
    updateScreening(
      (cur) => ({ ...cur, redFlags: nextFlags }),
      { noRedFlagsReviewed: undefined },
    );
  }

  function handleMarkRestNo() {
    if (readOnly) return;
    const nextFlags: Record<string, 'Yes' | 'No'> = { ...(rfMap ?? {}) };
    for (const def of activeDefs) {
      if (!nextFlags[def.id]) nextFlags[def.id] = 'No';
    }
    const anyYes = Object.values(nextFlags).includes('Yes');
    updateScreening(
      (cur) => ({
        ...cur,
        redFlags: nextFlags,
        redFlagBulkNegative: true,
      }),
      anyYes ? undefined : { noRedFlagsReviewed: true },
    );
  }

  function patchDisposition(patch: Partial<NonNullable<ScreeningV14['disposition']>>) {
    updateScreening((cur) => {
      const next = { ...cur.disposition, ...patch };
      const hasAny = Boolean(next.action || next.rationale?.trim() || next.advice?.trim());
      return { ...cur, disposition: hasAny ? next : undefined };
    });
  }

  const btVal = s.bloodThinner === undefined ? undefined : s.bloodThinner.yes ? 'yes' : 'no';
  const impVal = s.implants === undefined ? undefined : s.implants.yes ? 'yes' : 'no';

  return (
    <div className="space-y-3.5">
      {/* Cross-reference from Chief complaint systemic red-flag symptoms (read-only) */}
      {systemicRedFlags.length > 0 && (
        <div className="rounded-lg border border-[var(--amber)]/40 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]">
          ⚠ Noted in Chief complaint (review here; nothing is marked for you):{' '}
          <span className="font-semibold">{systemicRedFlags.join(', ')}</span>
        </div>
      )}

      {/* Gate button + active Red-Flag pills (folds to a clear summary strip once gate is confirmed) */}
      <div className="space-y-2.5">
        <div
          data-testid="safety-gate-bar"
          data-tone={gateOn && !reopenedPills ? 'clear' : undefined}
          className={`flex flex-wrap items-center gap-2 transition-colors ${
            gateOn && !reopenedPills
              ? 'rounded-lg border border-[var(--moss)]/50 bg-[var(--moss-light)] px-3 py-2 text-[var(--moss-strong)]'
              : ''
          }`}
        >
          <Button
            type="button"
            disabled={readOnly || hasYes}
            aria-pressed={gateOn}
            data-tone={gateOn ? 'clear' : undefined}
            onClick={handleGateToggle}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${toneClasses(
              'clear',
              gateOn,
            )}`}
          >
            ✓ No red flags — reviewed with patient
          </Button>
          {gateOn && !reopenedPills ? (
            <Button
              type="button"
              onClick={() => setReopenedPills(true)}
              className="text-xs font-medium text-[var(--moss-strong)] underline hover:text-[var(--ink)]"
            >
              Show red-flag pills
            </Button>
          ) : (
            <span className="text-xs text-[var(--muted)]">or tap any that apply:</span>
          )}
        </div>

        {pillsVisible && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Red flags">
            {activeDefs.map((def) => {
              const isYes = rfMap?.[def.id] === 'Yes';
              return (
                <Button
                  key={def.id}
                  type="button"
                  disabled={readOnly}
                  aria-pressed={isYes}
                  data-tone={isYes ? 'concern' : undefined}
                  title={def.label}
                  onClick={() => handlePillClick(def.id)}
                  className={`inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${toneClasses(
                    'concern',
                    isYes,
                  )}`}
                >
                  {isYes && <span aria-hidden="true">⚠</span>}
                  {def.short}
                </Button>
              );
            })}
          </div>
        )}
      </div>

      {/* Positive Red Flag callout + optional Safety Disposition */}
      {hasYes && (
        <div className="space-y-3 rounded-xl border border-[var(--amber)]/50 bg-[var(--amber-light)] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--amber-strong)]">
                ⚠ Safety disposition
              </div>
              <p className="mt-0.5 text-xs text-[var(--ink)]">
                Flagged: {yesDefs.map((d) => d.label).join('; ')}
              </p>
            </div>
            {!readOnly && hasUnanswered && (
              <Button
                type="button"
                onClick={handleMarkRestNo}
                className="rounded-full border border-[var(--amber)] bg-[var(--surface)] px-3 py-1 text-xs font-semibold text-[var(--amber-strong)] hover:bg-[var(--paper)]"
              >
                Mark the rest as No
              </Button>
            )}
          </div>

          <div>
            <FieldLabel hint="optional — never blocks saving">Action taken</FieldLabel>
            <SegmentedChoice
              ariaLabel="Action taken"
              disabled={readOnly}
              value={s.disposition?.action}
              options={DISPOSITION_ACTIONS}
              onChange={(action) => patchDisposition({ action })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 desktop:grid-cols-2">
            <div>
              <FieldLabel htmlFor="sf-rationale" hint="optional">
                What was found and done
              </FieldLabel>
              <input
                id="sf-rationale"
                type="text"
                disabled={readOnly}
                value={s.disposition?.rationale ?? ''}
                onChange={(e) => patchDisposition({ rationale: e.target.value || undefined })}
                placeholder="e.g. Night pain waking patient; GP notified"
                className={assessmentInputCls}
              />
            </div>

            <div>
              <FieldLabel htmlFor="sf-advice" hint="optional">
                Patient advice &amp; escalation instructions
              </FieldLabel>
              <input
                id="sf-advice"
                type="text"
                disabled={readOnly}
                value={s.disposition?.advice ?? ''}
                onChange={(e) => patchDisposition({ advice: e.target.value || undefined })}
                placeholder="e.g. Seek urgent review if symptoms worsen"
                className={assessmentInputCls}
              />
            </div>
          </div>
        </div>
      )}

      {/* Medical precautions in one compact row (wraps cleanly on phones; Pregnancy hidden for male patients) */}
      <div
        data-testid="safety-precautions-row"
        className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-[var(--border)]/60 pt-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-[var(--ink)]">Blood thinner</span>
          <SegmentedChoice
            ariaLabel="On blood thinner"
            disabled={readOnly}
            value={btVal}
            options={YES_NO_OPTIONS}
            onChange={(val) =>
              updateScreening((cur) => ({
                ...cur,
                bloodThinner:
                  val === undefined
                    ? undefined
                    : {
                        yes: val === 'yes',
                        ...(val === 'yes' && cur.bloodThinner?.details
                          ? { details: cur.bloodThinner.details }
                          : {}),
                      },
              }))
            }
          />
          {s.bloodThinner?.yes && (
            <input
              type="text"
              aria-label="Blood thinner details"
              disabled={readOnly}
              value={s.bloodThinner.details ?? ''}
              onChange={(e) =>
                updateScreening((cur) => ({
                  ...cur,
                  bloodThinner: {
                    yes: true,
                    details: e.target.value || undefined,
                  },
                }))
              }
              placeholder="Which medication?"
              className={`${assessmentInputCls} !w-44 !py-1 !text-xs`}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-[var(--ink)]">Implants / pacemaker</span>
          <SegmentedChoice
            ariaLabel="Implants or pacemaker"
            disabled={readOnly}
            value={impVal}
            options={YES_NO_OPTIONS}
            onChange={(val) =>
              updateScreening((cur) => ({
                ...cur,
                implants:
                  val === undefined
                    ? undefined
                    : {
                        yes: val === 'yes',
                        ...(val === 'yes' && cur.implants?.details
                          ? { details: cur.implants.details }
                          : {}),
                      },
              }))
            }
          />
          {s.implants?.yes && (
            <input
              type="text"
              aria-label="Implant or pacemaker details"
              disabled={readOnly}
              value={s.implants.details ?? ''}
              onChange={(e) =>
                updateScreening((cur) => ({
                  ...cur,
                  implants: {
                    yes: true,
                    details: e.target.value || undefined,
                  },
                }))
              }
              placeholder="Type / details"
              className={`${assessmentInputCls} !w-44 !py-1 !text-xs`}
            />
          )}
        </div>

        {showPregnancy && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-semibold text-[var(--ink)]">Pregnancy</span>
            <SegmentedChoice
              ariaLabel="Pregnancy status"
              disabled={readOnly}
              value={s.pregnancy}
              options={PREGNANCY_OPTIONS}
              onChange={(pregnancy) => updateScreening((cur) => ({ ...cur, pregnancy }))}
            />
          </div>
        )}
      </div>
    </div>
  );
}
