import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import { formatLoadStatus } from '@/domain/assessment/clinicalPicture';
import type { AssessmentPayloadV14, TreatmentV14 } from '@/domain/assessment/payload';
import { loadFieldsFor, regionGroup, type LoadField } from '@/domain/assessment/treatmentFields';
import { limitLine, openLimits, takesLimits, type LimitResult } from '@/domain/sports/limits';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { assessmentInputCls, Block, ChipButton, FieldLabel, revealChipSmCls, SegmentedChoice } from './AssessmentControls';
import { LimitsSection } from './LimitsSection';
import { useQuickFold } from './QuickView';

const WB_OPTIONS = ['NWB', 'TDWB', 'PWB', 'WBAT', 'FWB'] as const;

const SLING_OPTIONS = [
  { key: 'Sling worn', label: 'Sling worn' },
  { key: 'Weaning', label: 'Weaning' },
  { key: 'Out of sling', label: 'Out of sling' },
] as const;

const MOTION_PERMISSION_OPTIONS = [
  { key: 'PROM only', label: 'PROM only' },
  { key: 'AAROM', label: 'AAROM' },
  { key: 'AROM', label: 'AROM' },
] as const;

const PAIN_CEILING_OPTIONS = [
  { key: '≤3/10', label: '≤3/10' },
  { key: '≤5/10', label: '≤5/10' },
] as const;

/** Load fields whose place is the ACL card once a pathway is on. */
const ON_ACL_CARD: ReadonlySet<LoadField> = new Set<LoadField>(['weightBearing', 'romLimit', 'brace']);

function cleanLoadManagement(
  lm?: TreatmentV14['loadManagement']
): TreatmentV14['loadManagement'] | undefined {
  if (!lm) return undefined;
  const next: NonNullable<TreatmentV14['loadManagement']> = {};
  if (lm.weightBearing?.trim()) next.weightBearing = lm.weightBearing;
  if (lm.brace?.trim()) next.brace = lm.brace;
  if (lm.romLimit?.trim()) next.romLimit = lm.romLimit;
  if (lm.sling?.trim()) next.sling = lm.sling;
  if (lm.motionPermission?.trim()) next.motionPermission = lm.motionPermission;
  if (lm.liftCap?.trim()) next.liftCap = lm.liftCap;
  if (lm.painCeiling?.trim()) next.painCeiling = lm.painCeiling;
  if (lm.volumeCap?.trim()) next.volumeCap = lm.volumeCap;
  if (lm.restrictions?.trim()) next.restrictions = lm.restrictions;
  return Object.keys(next).length > 0 ? next : undefined;
}

function countLoadFields(lm?: TreatmentV14['loadManagement']): number {
  if (!lm) return 0;
  return Object.values(lm).filter((v) => typeof v === 'string' && v.trim().length > 0).length;
}

/** Surgery or a fracture usually comes with limits, so the block opens by itself. */
function expectsLimits(p: AssessmentPayloadV14): boolean {
  const cc = p.chiefComplaint;
  const surgery = cc.postSurgical;
  return (
    cc.onset === 'Post-Surgical' ||
    Boolean(surgery?.procedure || surgery?.surgeryType || surgery?.surgeryDate) ||
    Boolean(p.template?.id?.startsWith('postop')) ||
    /fractur/i.test(cc.presentingProblem ?? '')
  );
}

/** Every limit in force, in words: the ACL card's, then the ones typed in the note. */
export function limitsInWords(p: AssessmentPayloadV14, today?: string): string {
  const onCard = p.pathway && takesLimits(p.pathway) ? openLimits(p.pathway).map((l) => limitLine(l, today)) : [];
  return [...onCard, formatLoadStatus(p.treatment.loadManagement)].filter(Boolean).join(' · ');
}

/** What the patient may not do yet, asked before the examination. Stored where it always was (`treatment.loadManagement`, or the ACL pathway). */
export function LimitsBlock({ payload, previous, today, onChange, readOnly }: {
  payload: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  /** The note's clinic date. */
  today: string;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const tx = payload.treatment;
  const [showAllLoadFields, setShowAllLoadFields] = useState(false);
  const loadCount = countLoadFields(tx.loadManagement);
  // On an ACL pathway the weight-bearing, bend and brace limits are kept on the pathway, with an end date and who set
  // them; the note's own boxes show only while an older entry still holds one.
  const pathwayHasLimits = Boolean(payload.pathway && takesLimits(payload.pathway));
  const rawPrevLoad = useMemo(() => {
    const load = previous?.treatment?.loadManagement;
    if (!load || !pathwayHasLimits) return load;
    const { weightBearing: _w, romLimit: _r, brace: _b, ...rest } = load;
    void [_w, _r, _b];
    return rest;
  }, [previous, pathwayHasLimits]);
  const prevImpPrecautions = (previous?.impression?.precautions ?? '').trim();
  const prevLoad = useMemo(() => {
    if (!rawPrevLoad && !prevImpPrecautions) return undefined;
    if (prevImpPrecautions && !rawPrevLoad?.restrictions?.trim()) {
      return { ...rawPrevLoad, restrictions: prevImpPrecautions };
    }
    return rawPrevLoad;
  }, [rawPrevLoad, prevImpPrecautions]);
  const prevLoadText = formatLoadStatus(prevLoad);

  const region = payload.chiefComplaint.anatomicalRegion;
  const tplId = payload.template?.id;
  const loadGroup = regionGroup(region || '');
  const defaultLoadFields = useMemo(
    () => new Set<LoadField>(loadFieldsFor(region || '')),
    [region]
  );
  const showLoad = (field: LoadField) =>
    readOnly
      ? Boolean(tx.loadManagement?.[field])
      : Boolean(tx.loadManagement?.[field]) || (!(pathwayHasLimits && ON_ACL_CARD.has(field)) && (showAllLoadFields || defaultLoadFields.has(field)));
  const bracePlaceholder =
    loadGroup === 'lower'
      ? 'e.g. hinged knee brace locked 0–90°'
      : loadGroup === 'upper'
        ? 'e.g. counterforce strap / wrist splint'
        : 'e.g. soft collar / lumbar support';
  const restrictionsPlaceholder =
    loadGroup === 'lower'
      ? 'e.g. no running or jumping for 4 weeks'
      : loadGroup === 'upper'
        ? 'e.g. sling 3 weeks, no lifting > 2 kg'
        : loadGroup === 'spine'
          ? 'e.g. no lifting > 5 kg, avoid sustained flexion'
          : 'e.g. no lifting over 5 kg for 6 weeks';
  const isTendonCtx = !readOnly && tplId === 'postop-achilles';
  const hasTendonData = Boolean(tx.loadManagement?.painCeiling || tx.loadManagement?.volumeCap);

  const fold = useQuickFold(loadCount > 0 || pathwayHasLimits || Boolean(prevLoadText) || expectsLimits(payload));

  function patchLoad(patch: Partial<NonNullable<TreatmentV14['loadManagement']>>) {
    onChange((prev) => ({
      ...prev,
      treatment: { ...prev.treatment, loadManagement: cleanLoadManagement({ ...prev.treatment.loadManagement, ...patch }) },
    }));
  }

  /** The error is worked out on what is on screen; the change lands on the latest pathway. */
  function changePathway(apply: (p: PathwayRecord) => LimitResult): string | null {
    const check = apply(payload.pathway!);
    if (!check.ok) return check.error;
    onChange((prev) => {
      if (!prev.pathway) return prev;
      const r = apply(prev.pathway);
      return r.ok ? { ...prev, pathway: r.pathway } : prev;
    });
    return null;
  }

  if (readOnly && loadCount === 0 && !(pathwayHasLimits && openLimits(payload.pathway).length > 0)) return null;
  if (fold.folded && !readOnly) {
    return (
      <div className="border-t border-[var(--border)] py-3">
        <Button type="button" onClick={fold.open} className={revealChipSmCls}>+ Limits & precautions</Button>
      </div>
    );
  }
  return (
    <Block title="Limits & precautions" testId="limits-band">
          <div data-testid="load-management-panel" className="space-y-2.5">
            {pathwayHasLimits && payload.pathway && (
              <LimitsSection pathway={payload.pathway} today={today} readOnly={readOnly} onChange={changePathway} />
            )}
            {!readOnly && prevLoadText && loadCount === 0 && prevLoad && (
              <div
                data-testid="load-management-last"
                className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-[var(--border)] bg-[var(--paper)]/70 px-3 py-2 text-xs text-[var(--muted)]"
              >
                <span>
                  <strong className="font-semibold text-[var(--ink)]">last:</strong>{" "}
                  {prevLoadText}
                </span>
                <Button
                  type="button"
                  onClick={() => patchLoad({ ...prevLoad })}
                  className="rounded-full border border-[var(--teal)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-mist)]"
                >
                  Keep
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 tab:grid-cols-2">
              {showLoad("weightBearing") && (
                <div>
                  <FieldLabel>Weight-bearing status</FieldLabel>
                  <div
                    className="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Weight-bearing status"
                  >
                    {WB_OPTIONS.map((wb) => (
                      <ChipButton
                        key={wb}
                        selected={tx.loadManagement?.weightBearing === wb}
                        disabled={readOnly}
                        onClick={() =>
                          patchLoad({
                            weightBearing:
                              tx.loadManagement?.weightBearing === wb ? undefined : wb,
                          })
                        }
                      >
                        {wb}
                      </ChipButton>
                    ))}
                  </div>
                </div>
              )}

              {showLoad("motionPermission") && (
                <div>
                  <FieldLabel>Motion permission</FieldLabel>
                  <SegmentedChoice
                    ariaLabel="Motion permission"
                    disabled={readOnly}
                    value={tx.loadManagement?.motionPermission}
                    options={MOTION_PERMISSION_OPTIONS}
                    onChange={(motionPermission) => patchLoad({ motionPermission })}
                  />
                </div>
              )}

              {showLoad("sling") && (
                <div>
                  <FieldLabel>Sling / immobilizer</FieldLabel>
                  <SegmentedChoice
                    ariaLabel="Sling or immobilizer"
                    disabled={readOnly}
                    value={tx.loadManagement?.sling}
                    options={SLING_OPTIONS}
                    onChange={(sling) => patchLoad({ sling })}
                  />
                </div>
              )}

              {showLoad("romLimit") && (
                <div>
                  <FieldLabel htmlFor="lm-rom-limit">ROM limit</FieldLabel>
                  <input
                    id="lm-rom-limit"
                    type="text"
                    disabled={readOnly}
                    value={tx.loadManagement?.romLimit ?? ""}
                    onChange={(e) => patchLoad({ romLimit: e.target.value || undefined })}
                    placeholder="e.g. 0–110° pain-free"
                    className={assessmentInputCls}
                  />
                </div>
              )}

              {showLoad("brace") && (
                <div>
                  <FieldLabel htmlFor="lm-brace">Brace</FieldLabel>
                  <input
                    id="lm-brace"
                    type="text"
                    disabled={readOnly}
                    value={tx.loadManagement?.brace ?? ""}
                    onChange={(e) => patchLoad({ brace: e.target.value || undefined })}
                    placeholder={bracePlaceholder}
                    className={assessmentInputCls}
                  />
                </div>
              )}

              {Boolean(tx.loadManagement?.liftCap) && (
                <div>
                  <FieldLabel htmlFor="lm-lift-cap">Lifting / weight cap</FieldLabel>
                  <input
                    id="lm-lift-cap"
                    type="text"
                    disabled={readOnly}
                    value={tx.loadManagement?.liftCap ?? ""}
                    onChange={(e) => patchLoad({ liftCap: e.target.value || undefined })}
                    placeholder="e.g. no lifting > 5 kg"
                    className={assessmentInputCls}
                  />
                </div>
              )}

              {(isTendonCtx || hasTendonData || (!readOnly && showAllLoadFields)) && (
                <>
                  {(!readOnly || Boolean(tx.loadManagement?.painCeiling)) && (
                    <div>
                      <FieldLabel>Pain-monitoring ceiling</FieldLabel>
                      <SegmentedChoice
                        ariaLabel="Pain-monitoring ceiling"
                        disabled={readOnly}
                        value={tx.loadManagement?.painCeiling}
                        options={PAIN_CEILING_OPTIONS}
                        onChange={(painCeiling) => patchLoad({ painCeiling })}
                      />
                    </div>
                  )}

                  {(!readOnly || Boolean(tx.loadManagement?.volumeCap)) && (
                    <div>
                      <FieldLabel htmlFor="lm-volume-cap">Load / volume cap</FieldLabel>
                      <input
                        id="lm-volume-cap"
                        type="text"
                        disabled={readOnly}
                        value={tx.loadManagement?.volumeCap ?? ""}
                        onChange={(e) =>
                          patchLoad({ volumeCap: e.target.value || undefined })
                        }
                        placeholder="e.g. Heavy slow 3×/wk; avoid plyos if next-day AM pain ↑"
                        className={assessmentInputCls}
                      />
                    </div>
                  )}
                </>
              )}

              {showLoad("restrictions") && (
                <div className="tab:col-span-2">
                  <FieldLabel htmlFor="lm-restrictions">
                    Restrictions & precautions
                  </FieldLabel>
                  <input
                    id="lm-restrictions"
                    type="text"
                    disabled={readOnly}
                    value={tx.loadManagement?.restrictions ?? ""}
                    onChange={(e) =>
                      patchLoad({ restrictions: e.target.value || undefined })
                    }
                    placeholder={restrictionsPlaceholder}
                    className={assessmentInputCls}
                  />
                </div>
              )}
            </div>
            {!readOnly && (
              <Button type="button" onClick={() => setShowAllLoadFields((v) => !v)} className={revealChipSmCls}>
                {showAllLoadFields ? 'Fewer limits' : '+ All limits'}
              </Button>
            )}
          </div>
    </Block>
  );
}
