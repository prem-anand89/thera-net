import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import { SYSTEMIC_GROUPS } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14, ScreeningV14 } from '@/domain/assessment/payload';
import { formatDateDMY } from '@/domain/fiscalYear';
import { CONSENT_STATEMENT } from '@/domain/assessment/consent';
import type { PrecautionAnswer, SafetyHistory } from '@/domain/assessment/safetyHistory';
import { isRedFlagActive, RED_FLAGS } from '@/domain/assessment/sentences/safety';
import {
  assessmentInputCls,
  Block,
  ChipButton,
  FieldRow,
  SegmentedChoice,
  useRevealFocus,
} from './AssessmentControls';
import { LimitsBlock } from './LimitsBlock';
import { toneClasses } from './assessmentColours';

/** Unpressed gates look like any other unselected pill: a tint or a tick here read as "already screened". */
const GATE_IDLE_CLS =
  'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)] hover:bg-[var(--teal-mist)]';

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
  SYSTEMIC_GROUPS.flatMap((g) => g.items.filter((i) => i.redFlag).map((i) => i.label))
);

/** Last time's answer beside today's question; a Yes brought in from it waits here for a confirmation. */
function LastAnswer({ last, unconfirmedOn, readOnly, name, onConfirm }: {
  last?: PrecautionAnswer;
  /** Set while the answer shown is last time's and not confirmed. */
  unconfirmedOn?: string;
  readOnly: boolean;
  name: string;
  onConfirm?: () => void;
}) {
  if (unconfirmedOn) {
    return (
      <p data-testid="precaution-unconfirmed" className="flex flex-wrap items-center gap-2 text-xs text-[var(--amber-strong)]">
        From {formatDateDMY(unconfirmedOn)}, not confirmed yet
        {!readOnly && onConfirm && (
          <ChipButton selected={false} ariaLabel={`${name}: still the same`} onClick={onConfirm}>
            Still the same
          </ChipButton>
        )}
      </p>
    );
  }
  if (!last || readOnly) return null;
  return (
    <p data-testid="precaution-last" className="text-xs text-[var(--muted)]">
      last: {last.answer}
      {last.details ? ` (${last.details})` : ''}, {formatDateDMY(last.on)}
    </p>
  );
}

export function SafetySection({
  payload,
  onChange,
  readOnly,
  patientSex,
  last,
  consentDefaults,
  previous,
  today,
}: {
  previous?: AssessmentPayloadV14 | null;
  /** The note's clinic date, for limits that end. */
  today?: string;
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Patient sex from patient record ('M' hides Pregnancy status). */
  patientSex?: 'M' | 'F' | 'Other' | null;
  /** The last answers to the precautions in earlier assessments. */
  last?: SafetyHistory;
  /** What a fresh consent tick records: the note's day, today (no later date) and the signed-in person's name. */
  consentDefaults?: { on: string; today: string; by?: string };
}) {
  const s = payload.screening;
  const rfMap = s.redFlags;
  const { reveal } = useRevealFocus();
  // When "No red flags — reviewed with patient" is active, pills fold to one line until reopened
  const [reopenedPills, setReopenedPills] = useState(false);

  const activeDefs = useMemo(
    () => RED_FLAGS.filter((def) => isRedFlagActive(payload, def, rfMap?.[def.id] ?? '')),
    [payload, rfMap]
  );

  const yesDefs = useMemo(
    () => activeDefs.filter((def) => rfMap?.[def.id] === 'Yes'),
    [activeDefs, rfMap]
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
    RED_FLAG_SYSTEMIC_LABELS.has(sym)
  );

  function updateScreening(
    updater: (cur: ScreeningV14) => ScreeningV14,
    statementsPatch?: Partial<NonNullable<AssessmentPayloadV14['statements']>>
  ) {
    onChange((prev) => ({
      ...prev,
      screening: updater(prev.screening),
      ...(statementsPatch ? { statements: { ...prev.statements, ...statementsPatch } } : {}),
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
        { noRedFlagsReviewed: undefined }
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
      { noRedFlagsReviewed: true }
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
        !stillHasYes && remainingKeys.length === 0 ? { noRedFlagsReviewed: undefined } : undefined
      );
      return;
    }

    const nextFlags: Record<string, 'Yes' | 'No'> = { ...(rfMap ?? {}), [id]: 'Yes' };
    updateScreening((cur) => ({ ...cur, redFlags: nextFlags }), { noRedFlagsReviewed: undefined });
    if (!hasYes) reveal('safety-disposition');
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
      anyYes ? undefined : { noRedFlagsReviewed: true }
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
  const precautionsHasYes = Boolean(
    s.bloodThinner?.yes || s.implants?.yes || (showPregnancy && s.pregnancy === 'Yes')
  );
  const precautionsAllNo =
    btVal === 'no' && impVal === 'no' && (!showPregnancy || s.pregnancy === 'No' || s.pregnancy === 'N/A');
  const precautionsGateOn =
    !precautionsHasYes && precautionsAllNo && Boolean(payload.statements?.noPrecautionsReviewed);

  /** The answer is today's now: confirmed as it was, or changed. */
  function own(cur: ScreeningV14, key: 'bloodThinner' | 'implants'): ScreeningV14 {
    if (!cur.unconfirmed?.[key]) return cur;
    const next = { ...cur, unconfirmed: { ...cur.unconfirmed } };
    delete next.unconfirmed[key];
    if (Object.keys(next.unconfirmed).length) return next;
    return { ...next, unconfirmed: undefined };
  }

  function handlePrecautionsGateToggle() {
    if (readOnly || precautionsHasYes) return;
    if (precautionsGateOn) {
      updateScreening(
        (cur) => ({
          ...cur,
          bloodThinner: cur.bloodThinner?.yes === false ? undefined : cur.bloodThinner,
          implants: cur.implants?.yes === false ? undefined : cur.implants,
          ...(showPregnancy && cur.pregnancy === 'No' ? { pregnancy: undefined } : {}),
        }),
        { noPrecautionsReviewed: undefined }
      );
      return;
    }
    updateScreening(
      (cur) => ({
        ...cur,
        bloodThinner: cur.bloodThinner === undefined ? { yes: false } : cur.bloodThinner,
        implants: cur.implants === undefined ? { yes: false } : cur.implants,
        ...(showPregnancy ? { pregnancy: cur.pregnancy === undefined ? 'No' : cur.pregnancy } : {}),
      }),
      { noPrecautionsReviewed: true }
    );
  }

  return (
    <div>
      <Block title="Red flags" testId="safety-block-red-flags">
        {/* Cross-reference from Chief complaint systemic red-flag symptoms (read-only) */}
        {systemicRedFlags.length > 0 && (
          <FieldRow label="Noted earlier">
            <p className="border-l-2 border-[var(--amber)] pl-2.5 text-xs text-[var(--amber-strong)]">
              ⚠ Noted in Chief complaint (review here; nothing is marked for you):{' '}
              <span className="font-semibold">{systemicRedFlags.join(', ')}</span>
            </p>
          </FieldRow>
        )}

        {/* Gate button + red-flag pills in one flow (no separate Flags row/divider) */}
        <FieldRow label="Screening">
          <div className="flex flex-col gap-2">
            <div
              data-testid="safety-gate-bar"
              data-tone={gateOn && !reopenedPills ? 'clear' : undefined}
              className={`flex flex-wrap items-center gap-2 transition-colors ${
                gateOn && !reopenedPills ? 'text-[var(--moss-strong)]' : ''
              }`}
            >
              <Button
                type="button"
                disabled={readOnly || hasYes}
                aria-pressed={gateOn}
                data-tone={gateOn ? 'clear' : undefined}
                onClick={handleGateToggle}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                  gateOn ? toneClasses('clear', true) : GATE_IDLE_CLS
                }`}
              >
                {gateOn ? '✓ ' : ''}No red flags — reviewed with patient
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

            {!hasYes && hasUnanswered && activeDefs.some((def) => rfMap?.[def.id]) && (
              <p data-testid="safety-not-asked" className="text-xs text-[var(--amber-strong)]">
                Not asked yet: {activeDefs.filter((def) => !rfMap?.[def.id]).map((def) => def.short).join('; ')}
              </p>
            )}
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
                        isYes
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
        </FieldRow>

        {/* Positive Red Flag disposition — plain FieldRows without an inner card */}
        {hasYes && (
          <>
            <FieldRow
              testId="safety-disposition"
              label={<span className="font-semibold text-[var(--rust)]">⚠ Safety disposition</span>}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--rust)]">
                  <span className="font-semibold">Flagged: </span>
                  {yesDefs.map((d) => d.label).join('; ')}
                </p>
                {!readOnly && hasUnanswered && (
                  <Button
                    type="button"
                    onClick={handleMarkRestNo}
                    className="rounded-full border border-[var(--rust)]/50 bg-[var(--surface)] px-3 py-1 text-xs font-semibold text-[var(--rust)] hover:border-[var(--rust)] hover:bg-[var(--rust-light)]"
                  >
                    Mark the rest as No
                  </Button>
                )}
              </div>
            </FieldRow>

            <FieldRow label="Action taken">
              <div
                role="group"
                aria-label="Action taken"
                className="flex flex-wrap items-center gap-1.5"
              >
                {DISPOSITION_ACTIONS.map((opt) => (
                  <ChipButton
                    key={opt.key}
                    selected={s.disposition?.action === opt.key}
                    disabled={readOnly}
                    onClick={() =>
                      patchDisposition({
                        action: s.disposition?.action === opt.key ? undefined : opt.key,
                      })
                    }
                  >
                    {opt.label}
                  </ChipButton>
                ))}
              </div>
            </FieldRow>

            <FieldRow label="What was found and done" htmlFor="sf-rationale">
              <input
                id="sf-rationale"
                type="text"
                disabled={readOnly}
                value={s.disposition?.rationale ?? ''}
                onChange={(e) => patchDisposition({ rationale: e.target.value || undefined })}
                placeholder="e.g. Night pain waking patient; GP notified"
                className={assessmentInputCls}
              />
            </FieldRow>

            <FieldRow label="Patient advice & escalation instructions" htmlFor="sf-advice">
              <input
                id="sf-advice"
                type="text"
                disabled={readOnly}
                value={s.disposition?.advice ?? ''}
                onChange={(e) => patchDisposition({ advice: e.target.value || undefined })}
                placeholder="e.g. Seek urgent review if symptoms worsen"
                className={assessmentInputCls}
              />
            </FieldRow>
          </>
        )}
      </Block>

      {/* Medical precautions: one-tap gate + wrapped precaution controls inside FieldRow */}
      <Block title="Precautions" testId="safety-block-precautions">
        <FieldRow label="Medical">
          <div className="flex flex-col gap-2.5">
            <div>
              <Button
                type="button"
                disabled={readOnly || precautionsHasYes}
                aria-pressed={precautionsGateOn}
                data-tone={precautionsGateOn ? 'clear' : undefined}
                onClick={handlePrecautionsGateToggle}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                  precautionsGateOn ? toneClasses('clear', true) : GATE_IDLE_CLS
                }`}
              >
                {precautionsGateOn ? '✓ ' : ''}None apply — asked
              </Button>
            </div>

            <div
              data-testid="safety-precautions-row"
              className="flex flex-col divide-y divide-[var(--border)]/55 tab:flex-row tab:flex-wrap tab:items-start tab:gap-x-8 tab:gap-y-2.5 tab:divide-y-0"
            >
              <div className="flex flex-col gap-1.5 py-2 first:pt-0.5 last:pb-0 tab:py-0">
                <div className="flex items-center justify-between gap-2 tab:flex-col tab:items-start tab:gap-1.5">
                  <span className="text-label font-semibold text-[var(--ink)] tab:font-medium tab:text-[var(--muted)]">
                    Blood thinner
                  </span>
                  <SegmentedChoice
                    ariaLabel="On blood thinner"
                    disabled={readOnly}
                    value={btVal}
                    options={YES_NO_OPTIONS}
                    onChange={(val) =>
                      updateScreening(
                        (cur) => ({
                          ...own(cur, 'bloodThinner'),
                          bloodThinner:
                            val === undefined
                              ? undefined
                              : {
                                  yes: val === 'yes',
                                  ...(val === 'yes' && cur.bloodThinner?.details
                                    ? { details: cur.bloodThinner.details }
                                    : {}),
                                },
                        }),
                        { noPrecautionsReviewed: undefined }
                      )
                    }
                  />
                </div>
                <LastAnswer
                  name="Blood thinner"
                  last={last?.bloodThinner}
                  unconfirmedOn={s.unconfirmed?.bloodThinner}
                  readOnly={readOnly}
                  onConfirm={() => updateScreening((cur) => own(cur, 'bloodThinner'))}
                />
                {s.bloodThinner?.yes && (
                  <input
                    type="text"
                    aria-label="Blood thinner details"
                    disabled={readOnly}
                    value={s.bloodThinner.details ?? ''}
                    onChange={(e) =>
                      updateScreening((cur) => ({
                        ...own(cur, 'bloodThinner'),
                        bloodThinner: {
                          yes: true,
                          details: e.target.value || undefined,
                        },
                      }))
                    }
                    placeholder="Which medication?"
                    className={`${assessmentInputCls} min-w-[12rem] !py-1 !text-xs`}
                  />
                )}
              </div>

              <div className="flex flex-col gap-1.5 py-2 first:pt-0.5 last:pb-0 tab:py-0">
                <div className="flex items-center justify-between gap-2 tab:flex-col tab:items-start tab:gap-1.5">
                  <span className="text-label font-semibold text-[var(--ink)] tab:font-medium tab:text-[var(--muted)]">
                    Implants / pacemaker
                  </span>
                  <SegmentedChoice
                    ariaLabel="Implants or pacemaker"
                    disabled={readOnly}
                    value={impVal}
                    options={YES_NO_OPTIONS}
                    onChange={(val) =>
                      updateScreening(
                        (cur) => ({
                          ...own(cur, 'implants'),
                          implants:
                            val === undefined
                              ? undefined
                              : {
                                  yes: val === 'yes',
                                  ...(val === 'yes' && cur.implants?.details
                                    ? { details: cur.implants.details }
                                    : {}),
                                },
                        }),
                        { noPrecautionsReviewed: undefined }
                      )
                    }
                  />
                </div>
                <LastAnswer
                  name="Implants / pacemaker"
                  last={last?.implants}
                  unconfirmedOn={s.unconfirmed?.implants}
                  readOnly={readOnly}
                  onConfirm={() => updateScreening((cur) => own(cur, 'implants'))}
                />
                {s.implants?.yes && (
                  <input
                    type="text"
                    aria-label="Implant or pacemaker details"
                    disabled={readOnly}
                    value={s.implants.details ?? ''}
                    onChange={(e) =>
                      updateScreening((cur) => ({
                        ...own(cur, 'implants'),
                        implants: {
                          yes: true,
                          details: e.target.value || undefined,
                        },
                      }))
                    }
                    placeholder="Type / details"
                    className={`${assessmentInputCls} min-w-[12rem] !py-1 !text-xs`}
                  />
                )}
              </div>

              {showPregnancy && (
                <div className="flex flex-col gap-1.5 py-2 first:pt-0.5 last:pb-0 tab:py-0">
                  <div className="flex items-center justify-between gap-2 tab:flex-col tab:items-start tab:gap-1.5">
                    <span className="text-label font-semibold text-[var(--ink)] tab:font-medium tab:text-[var(--muted)]">
                      Pregnancy
                    </span>
                    <SegmentedChoice
                      ariaLabel="Pregnancy status"
                      disabled={readOnly}
                      value={s.pregnancy}
                      options={PREGNANCY_OPTIONS}
                      onChange={(pregnancy) =>
                        updateScreening((cur) => ({ ...cur, pregnancy }), {
                          noPrecautionsReviewed: undefined,
                        })
                      }
                    />
                  </div>
                  <LastAnswer name="Pregnancy" last={last?.pregnancy} readOnly={readOnly} />
                </div>
              )}
            </div>
          </div>
        </FieldRow>
      </Block>

      {today && <LimitsBlock payload={payload} previous={previous} today={today} onChange={onChange} readOnly={readOnly} />}

      {(consentDefaults || payload.consent) && (
        <Block title="Consent" testId="safety-block-consent">
          <FieldRow label="Optional">
            <div className="flex flex-col gap-2">
              <label className="flex min-h-8 items-start gap-2 text-sm text-[var(--ink)]">
                <input
                  type="checkbox"
                  disabled={readOnly || !consentDefaults}
                  checked={Boolean(payload.consent)}
                  onChange={(e) => {
                    const ticked = e.target.checked;
                    onChange((prev) => {
                      const next = { ...prev };
                      delete next.consent;
                      return ticked && consentDefaults
                        ? { ...next, consent: { on: consentDefaults.on, ...(consentDefaults.by ? { by: consentDefaults.by } : {}) } }
                        : next;
                    });
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--teal)]"
                />
                <span>{CONSENT_STATEMENT}</span>
              </label>
              {payload.consent && (
                <p data-testid="consent-record" className="flex flex-wrap items-center gap-2 pl-6 text-xs text-[var(--muted)]">
                  {readOnly || !consentDefaults ? (
                    <span>Agreed on {formatDateDMY(payload.consent.on)}</span>
                  ) : (
                    <label className="inline-flex items-center gap-2">
                      Agreed on
                      <input
                        type="date"
                        value={payload.consent.on}
                        max={consentDefaults.today}
                        onChange={(e) => {
                          const on = e.target.value;
                          if (!/^20\d{2}-\d{2}-\d{2}$/.test(on) || on > consentDefaults.today) return;
                          onChange((prev) => (prev.consent ? { ...prev, consent: { ...prev.consent, on } } : prev));
                        }}
                        className={`${assessmentInputCls} w-auto !py-1 !text-xs`}
                      />
                    </label>
                  )}
                  {payload.consent.by && <span>recorded by {payload.consent.by}</span>}
                </p>
              )}
            </div>
          </FieldRow>
        </Block>
      )}
    </div>
  );
}
