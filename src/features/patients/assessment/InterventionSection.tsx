import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import type {
  AssessmentPayloadV14,
  InterventionDoseV14,
  Response3,
  TreatmentV14,
} from '@/domain/assessment/payload';
import {
  assessmentInputCls,
  ChipButton,
  FieldLabel,
  InlinePlusToggle,
  noSpinnerCls,
  SegmentedChoice,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';

type DoseCategory = InterventionDoseV14['category'];

const MANUAL_CHIPS = [
  'Joint mobilisation',
  'Manipulation',
  'MFR',
  'Taping/KT',
  'Dry needling',
  'Fascial Manipulation (FM)',
  'Visceral Manipulation (VM)',
  'Craniosacral Therapy (CST)',
  'PNF',
  'Muscle Energy Technique (METs)',
  'Neurodynamic mobilization',
  'Canalith repositioning (Epley / Semont / Lempert)',
] as const;

const MODALITY_CHIPS = [
  'Ultrasound',
  'TENS',
  'IFC',
  'Heat/ice',
  'Laser',
  'Shockwave',
  'Spinal Decompression',
  'NMES',
  'Pneumatic Compression',
] as const;

const EXERCISE_GROUPS: readonly { label: string; items: readonly string[] }[] = [
  {
    label: 'Strength-based',
    items: [
      'Strengthening (general)',
      'Eccentric loading',
      'Isometric loading',
      'Closed-chain',
      'Open-chain',
    ],
  },
  {
    label: 'Mobility-based',
    items: ['Stretching', 'ROM exercises'],
  },
  {
    label: 'Motor control / neuromuscular',
    items: [
      'Neuromuscular re-education',
      'Motor control/stabilization',
      'Proprioception/balance training',
    ],
  },
  {
    label: 'Neurorehabilitation / function',
    items: [
      'Gait training',
      'Transfer & bed-mobility training',
      'Task-specific / ADL training',
      'Tone / spasticity management',
      'Cueing & dual-task training',
      'Mirror therapy / CIMT',
      'Vestibular rehabilitation (VOR / habituation)',
      'Facial neuromuscular re-education',
    ],
  },
  {
    label: 'Power / performance',
    items: [
      'Plyometric',
      'Agility/change-of-direction',
      'Sport-specific/return-to-activity drills',
    ],
  },
  {
    label: 'Cardiopulmonary',
    items: [
      'Aerobic conditioning',
      'Breathing exercises',
      'Airway clearance techniques',
      'ACBT',
      'PEP / oscillatory PEP',
      'Huff / FET',
    ],
  },
];

interface QuickTxItem {
  type: string;
  category: DoseCategory;
  context?: 'core' | 'neuro' | 'cardio' | 'tendon';
}

const QUICK_TX: readonly QuickTxItem[] = [
  { type: 'Joint mobilisation', category: 'Manual therapy', context: 'core' },
  { type: 'MFR', category: 'Manual therapy', context: 'core' },
  { type: 'Taping/KT', category: 'Manual therapy', context: 'core' },
  { type: 'Dry needling', category: 'Manual therapy', context: 'core' },
  { type: 'TENS', category: 'Modality', context: 'core' },
  { type: 'Heat/ice', category: 'Modality', context: 'core' },
  { type: 'Ultrasound', category: 'Modality', context: 'core' },
  { type: 'Strengthening (general)', category: 'Therapeutic exercise', context: 'core' },
  { type: 'ROM exercises', category: 'Therapeutic exercise', context: 'core' },
  { type: 'Proprioception/balance training', category: 'Therapeutic exercise', context: 'core' },
  // Neurological focus quick chips
  { type: 'Gait training', category: 'Therapeutic exercise', context: 'neuro' },
  { type: 'Transfer & bed-mobility training', category: 'Therapeutic exercise', context: 'neuro' },
  { type: 'Task-specific / ADL training', category: 'Therapeutic exercise', context: 'neuro' },
  { type: 'Tone / spasticity management', category: 'Therapeutic exercise', context: 'neuro' },
  { type: 'Neuromuscular re-education', category: 'Therapeutic exercise', context: 'neuro' },
  { type: 'Cueing & dual-task training', category: 'Therapeutic exercise', context: 'neuro' },
  { type: 'PNF', category: 'Manual therapy', context: 'neuro' },
  { type: 'NMES', category: 'Modality', context: 'neuro' },
  // Tendon context
  { type: 'Isometric loading', category: 'Therapeutic exercise', context: 'tendon' },
  { type: 'Eccentric loading', category: 'Therapeutic exercise', context: 'tendon' },
  // Cardiopulmonary context
  { type: 'Breathing exercises', category: 'Therapeutic exercise', context: 'cardio' },
  { type: 'Airway clearance techniques', category: 'Therapeutic exercise', context: 'cardio' },
  { type: 'Aerobic conditioning', category: 'Therapeutic exercise', context: 'cardio' },
  { type: 'ACBT', category: 'Therapeutic exercise', context: 'cardio' },
  { type: 'PEP / oscillatory PEP', category: 'Therapeutic exercise', context: 'cardio' },
  { type: 'Huff / FET', category: 'Therapeutic exercise', context: 'cardio' },
];

const GRADE_OPTIONS = [
  { key: 'I' as const, label: 'I' },
  { key: 'II' as const, label: 'II' },
  { key: 'III' as const, label: 'III' },
  { key: 'IV' as const, label: 'IV' },
  { key: 'V' as const, label: 'V' },
] as const;

const RESPONSE_OPTIONS = [
  { key: 'Better' as const, label: 'Better', tone: 'clear' as const },
  { key: 'Same' as const, label: 'Same', tone: 'quiet' as const },
  { key: 'Worse' as const, label: 'Worse', tone: 'concern' as const },
] as const;

const RPE_OPTIONS = [
  { key: '4', label: 'RPE 3–4 (Light)' },
  { key: '6', label: 'RPE 5–6 (Mod)' },
  { key: '8', label: 'RPE 7–8 (Hard)' },
  { key: '10', label: 'RPE 9–10 (Max)' },
] as const;

const ASSISTANCE_OPTIONS = [
  { key: 'Independent', label: 'Independent' },
  { key: 'Supervision', label: 'Supervision' },
  { key: 'Min assist', label: 'Min assist' },
  { key: 'Mod assist', label: 'Mod assist' },
  { key: 'Max assist', label: 'Max assist' },
] as const;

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

function collectRiskAlerts(p: AssessmentPayloadV14): { alerts: string[]; hasAllergy: boolean } {
  const alerts: string[] = [];
  const rawAllergies = (p.history.allergies ?? '').trim();
  const allergies = rawAllergies
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x && x !== 'NKDA')
    .join(', ');
  if (allergies) {
    alerts.push(
      `Allergy: ${allergies}${/latex|adhesive|tape|plaster|rubber/i.test(allergies) ? ' — check before taping' : ''}`,
    );
  }
  if (p.screening.bloodThinner?.yes) {
    const det = (p.screening.bloodThinner.details ?? '').trim();
    alerts.push(`On blood thinner${det ? `: ${det}` : ''}`);
  }
  if (p.screening.implants?.yes) {
    const det = (p.screening.implants.details ?? '').trim();
    alerts.push(`Implants / pacemaker${det ? `: ${det}` : ''}`);
  }
  return { alerts, hasAllergy: Boolean(allergies) };
}

function doseHasDetails(d: InterventionDoseV14): boolean {
  return Boolean(
    d.region?.trim() ||
      d.grade ||
      d.duration?.trim() ||
      d.parameters?.trim() ||
      d.location?.trim() ||
      d.contraindicationsChecked ||
      d.exercise?.trim() ||
      d.sets !== undefined ||
      d.reps !== undefined ||
      d.load?.trim() ||
      d.rpe !== undefined ||
      d.assistance ||
      d.response,
  );
}

function cleanLoadManagement(
  lm?: TreatmentV14['loadManagement'],
): TreatmentV14['loadManagement'] | undefined {
  if (!lm) return undefined;
  const next: NonNullable<TreatmentV14['loadManagement']> = {};
  if (lm.weightBearing?.trim()) next.weightBearing = lm.weightBearing.trim();
  if (lm.brace?.trim()) next.brace = lm.brace.trim();
  if (lm.romLimit?.trim()) next.romLimit = lm.romLimit.trim();
  if (lm.sling?.trim()) next.sling = lm.sling.trim();
  if (lm.motionPermission?.trim()) next.motionPermission = lm.motionPermission.trim();
  if (lm.liftCap?.trim()) next.liftCap = lm.liftCap.trim();
  if (lm.painCeiling?.trim()) next.painCeiling = lm.painCeiling.trim();
  if (lm.volumeCap?.trim()) next.volumeCap = lm.volumeCap.trim();
  if (lm.restrictions?.trim()) next.restrictions = lm.restrictions.trim();
  return Object.keys(next).length > 0 ? next : undefined;
}

function countLoadFields(lm?: TreatmentV14['loadManagement']): number {
  if (!lm) return 0;
  return Object.values(lm).filter((v) => typeof v === 'string' && v.trim().length > 0).length;
}

export function InterventionSection({
  payload,
  onChange,
  readOnly,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const tx = payload.treatment;
  const doses = useMemo(() => tx.interventionDosage ?? [], [tx.interventionDosage]);
  const selectedTypes = useMemo(() => new Set(doses.map((d) => d.type)), [doses]);

  const [openManual, setOpenManual] = useState(false);
  const [openModalities, setOpenModalities] = useState(false);
  const [openExercises, setOpenExercises] = useState(false);
  const [customDrafts, setCustomDrafts] = useState<Record<DoseCategory, string>>({
    'Manual therapy': '',
    Modality: '',
    'Therapeutic exercise': '',
  });
  const [openDoseTypes, setOpenDoseTypes] = useState<Set<string>>(() => new Set());
  const [manualLoadOpen, setManualLoadOpen] = useState<boolean | null>(null);
  const [showAllLoadFields, setShowAllLoadFields] = useState(false);
  const [showNotes, setShowNotes] = useState(() => Boolean(tx.notes?.trim()));
  const notesRef = useRef<HTMLTextAreaElement>(null);

  const notesOpen = readOnly ? Boolean(tx.notes?.trim()) : showNotes;

  useEffect(() => {
    const el = notesRef.current;
    if (!el || !notesOpen) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
    }
  }, [tx.notes, notesOpen]);

  const { alerts, hasAllergy } = useMemo(() => collectRiskAlerts(payload), [payload]);
  const tapingSelected = selectedTypes.has('Taping/KT');

  const isPostOpTemplate = Boolean(payload.template?.id?.startsWith('postop-'));
  const isPostSurg = payload.chiefComplaint.onset === 'Post-Surgical';
  const loadCount = countLoadFields(tx.loadManagement);
  // Shown open automatically for post-op templates / post-surgical onset (without auto-filling data)
  const loadOpen =
    manualLoadOpen !== null ? manualLoadOpen : isPostOpTemplate || isPostSurg || loadCount > 0;

  const region = payload.chiefComplaint.anatomicalRegion;
  const tplId = payload.template?.id;
  const isShoulderCtx =
    tplId === 'postop-rc' ||
    tplId === 'postop-labral' ||
    region === 'Shoulder' ||
    region === 'Elbow' ||
    region === 'Wrist / Hand';
  const isTendonCtx = tplId === 'postop-achilles';
  const hasShoulderData = Boolean(
    tx.loadManagement?.sling || tx.loadManagement?.motionPermission || tx.loadManagement?.liftCap,
  );
  const hasTendonData = Boolean(tx.loadManagement?.painCeiling || tx.loadManagement?.volumeCap);

  const visibleQuickTx = useMemo(() => {
    const neuroOn = Boolean(payload.lenses?.neuro);
    const cardioOn = Boolean(payload.lenses?.cardio);
    const tendonOn = tplId === 'postop-achilles';
    const items = QUICK_TX.filter((item) => {
      if (item.context === 'core') return true;
      if (selectedTypes.has(item.type)) return true;
      if (item.context === 'neuro' && neuroOn) return true;
      if (item.context === 'cardio' && cardioOn) return true;
      if (item.context === 'tendon' && tendonOn) return true;
      return false;
    });
    if (neuroOn) {
      return [...items].sort((a, b) => {
        const aRank = a.context === 'neuro' ? 0 : 1;
        const bRank = b.context === 'neuro' ? 0 : 1;
        return aRank - bRank;
      });
    }
    return items;
  }, [payload.lenses?.neuro, payload.lenses?.cardio, tplId, selectedTypes]);

  const manualCount = doses.filter((d) => d.category === 'Manual therapy').length;
  const modalityCount = doses.filter((d) => d.category === 'Modality').length;
  const exerciseCount = doses.filter((d) => d.category === 'Therapeutic exercise').length;

  function updateTreatment(updater: (cur: TreatmentV14) => TreatmentV14) {
    onChange((prev) => ({
      ...prev,
      treatment: updater(prev.treatment),
    }));
  }

  function removeTreatment(type: string) {
    if (readOnly) return;
    const removedIdx = doses.findIndex((d) => d.type === type);
    if (removedIdx < 0) return;
    const removedDose = doses[removedIdx];
    const wasOpen = openDoseTypes.has(type);
    setOpenDoseTypes((prev) => {
      if (!prev.has(type)) return prev;
      const next = new Set(prev);
      next.delete(type);
      return next;
    });
    updateTreatment((cur) => {
      const next = (cur.interventionDosage ?? []).filter((d) => d.type !== type);
      return { ...cur, interventionDosage: next.length ? next : undefined };
    });
    notifyRemove(removedDose.type, () => {
      updateTreatment((cur) => {
        const list = [...(cur.interventionDosage ?? [])];
        if (list.some((d) => d.type === removedDose.type)) return cur;
        list.splice(Math.min(removedIdx, list.length), 0, removedDose);
        return { ...cur, interventionDosage: list };
      });
      if (wasOpen) {
        setOpenDoseTypes((prev) => new Set(prev).add(removedDose.type));
      }
    });
  }

  function toggleTreatment(category: DoseCategory, type: string) {
    if (readOnly) return;
    if (selectedTypes.has(type)) {
      removeTreatment(type);
    } else {
      updateTreatment((cur) => ({
        ...cur,
        interventionDosage: [...(cur.interventionDosage ?? []), { category, type }],
      }));
    }
  }

  function addCustomTreatment(category: DoseCategory) {
    if (readOnly) return;
    const trimmed = customDrafts[category].trim();
    if (!trimmed) return;
    const isDuplicate = doses.some((d) => d.type.trim().toLowerCase() === trimmed.toLowerCase());
    if (isDuplicate) {
      setCustomDrafts((prev) => ({ ...prev, [category]: '' }));
      return;
    }
    updateTreatment((cur) => ({
      ...cur,
      interventionDosage: [...(cur.interventionDosage ?? []), { category, type: trimmed }],
    }));
    setCustomDrafts((prev) => ({ ...prev, [category]: '' }));
  }

  function setTreatmentNotes(raw: string) {
    updateTreatment((cur) => {
      if (!raw.trim()) {
        if (cur.notes === undefined) return cur;
        const rest = { ...cur };
        delete rest.notes;
        return rest;
      }
      return { ...cur, notes: raw };
    });
  }

  function patchDose(type: string, patch: Partial<InterventionDoseV14>) {
    updateTreatment((cur) => {
      const next = (cur.interventionDosage ?? []).map((d) => {
        if (d.type !== type) return d;
        const merged: InterventionDoseV14 = { ...d, ...patch };
        if (!merged.region?.trim()) delete merged.region;
        if (!merged.grade) delete merged.grade;
        if (!merged.duration?.trim()) delete merged.duration;
        if (!merged.parameters?.trim()) delete merged.parameters;
        if (!merged.location?.trim()) delete merged.location;
        if (!merged.contraindicationsChecked) delete merged.contraindicationsChecked;
        if (!merged.exercise?.trim()) delete merged.exercise;
        if (merged.sets === undefined || !Number.isFinite(merged.sets)) delete merged.sets;
        if (merged.reps === undefined || !Number.isFinite(merged.reps)) delete merged.reps;
        if (!merged.load?.trim()) delete merged.load;
        if (merged.rpe === undefined || !Number.isFinite(merged.rpe)) delete merged.rpe;
        if (!merged.assistance) delete merged.assistance;
        if (!merged.response) delete merged.response;
        return merged;
      });
      return { ...cur, interventionDosage: next.length ? next : undefined };
    });
  }

  function patchLoad(patch: Partial<NonNullable<TreatmentV14['loadManagement']>>) {
    updateTreatment((cur) => ({
      ...cur,
      loadManagement: cleanLoadManagement({ ...cur.loadManagement, ...patch }),
    }));
  }

  function setSessionResponse(response: Response3 | undefined) {
    updateTreatment((cur) => {
      if (!response) {
        if (!cur.session) return cur;
        const rest = { ...cur.session };
        delete rest.response;
        return { ...cur, session: Object.keys(rest).length ? rest : undefined };
      }
      return { ...cur, session: { ...cur.session, response } };
    });
  }

  const sessionResp =
    tx.session?.response === 'Better' ||
    tx.session?.response === 'Same' ||
    tx.session?.response === 'Worse'
      ? tx.session.response
      : undefined;

  return (
    <div className="space-y-4" onKeyDown={handleNumberEnterNav}>
      {/* Risk summary line — read-only, shown only when allergies / blood thinner / implants exist */}
      {alerts.length > 0 && (
        <div
          data-testid="intervention-risk-line"
          className="rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
        >
          <span className="font-semibold">⚠ Risks on file: </span>
          {alerts.join(' · ')}
        </div>
      )}

      {/* Treatment today: quick chip row + "+ dose" per selected treatment */}
      <div className="space-y-3">
        <div>
          <FieldLabel hint="tap what you did — dosage is optional">Treatment today</FieldLabel>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Treatment today">
            {visibleQuickTx.map((item) => (
              <ChipButton
                key={item.type}
                selected={selectedTypes.has(item.type)}
                disabled={readOnly}
                onClick={() => toggleTreatment(item.category, item.type)}
              >
                {item.type}
              </ChipButton>
            ))}
          </div>
        </div>

        {/* Taping caution when Taping/KT is selected and patient has allergies */}
        {tapingSelected && hasAllergy && (
          <div
            data-testid="taping-caution"
            className="rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
          >
            ⚠ Allergies on file — check adhesive/latex sensitivity before taping.
          </div>
        )}

        {/* Selected treatments: "+ dose" opens dose fields directly below each selected item */}
        {doses.length > 0 && (
          <div className="divide-y divide-[var(--border)]/80 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {doses.map((dose) => {
              const isOpen = openDoseTypes.has(dose.type) || doseHasDetails(dose);
              return (
                <div key={dose.type} className="px-3 py-2.5" data-testid={`dose-slot-${dose.type}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--ink)]">{dose.type}</span>
                      <span className="text-[11px] text-[var(--muted)]">{dose.category}</span>
                    </div>
                    {!readOnly && (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? 'Hide' : 'Add'} dose for ${dose.type}`}
                          onClick={() =>
                            setOpenDoseTypes((prev) => {
                              const next = new Set(prev);
                              if (next.has(dose.type)) next.delete(dose.type);
                              else next.add(dose.type);
                              return next;
                            })
                          }
                          className="text-xs font-semibold text-[var(--teal)] hover:underline"
                        >
                          {isOpen ? '− dose' : '+ dose'}
                        </Button>
                        <Button
                          type="button"
                          aria-label={`Remove ${dose.type}`}
                          onClick={() => removeTreatment(dose.type)}
                          className="rounded-md px-1.5 py-0.5 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)]"
                        >
                          ✕
                        </Button>
                      </div>
                    )}
                  </div>

                  {isOpen && (
                    <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-[var(--border)]/60 pt-2.5 tab:grid-cols-2">
                      {dose.category === 'Manual therapy' && (
                        <>
                          <div>
                            <FieldLabel htmlFor={`dose-region-${dose.type}`}>
                              Target region / structure
                            </FieldLabel>
                            <input
                              id={`dose-region-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} target region`}
                              value={dose.region ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { region: e.target.value || undefined })
                              }
                              placeholder="e.g. C5–C6 facet"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          {(dose.type === 'Joint mobilisation' || dose.type === 'Manipulation') && (
                            <div>
                              <FieldLabel>Grade</FieldLabel>
                              <SegmentedChoice
                                ariaLabel={`${dose.type} grade`}
                                disabled={readOnly}
                                value={dose.grade}
                                options={GRADE_OPTIONS}
                                onChange={(grade) => patchDose(dose.type, { grade })}
                              />
                            </div>
                          )}

                          <div>
                            <FieldLabel htmlFor={`dose-dur-${dose.type}`}>Duration</FieldLabel>
                            <input
                              id={`dose-dur-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} duration`}
                              value={dose.duration ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { duration: e.target.value || undefined })
                              }
                              placeholder="e.g. 5 mins"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div>
                            <FieldLabel>Patient response</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} response`}
                              disabled={readOnly}
                              value={dose.response}
                              options={RESPONSE_OPTIONS}
                              onChange={(response) => patchDose(dose.type, { response })}
                            />
                          </div>
                        </>
                      )}

                      {dose.category === 'Modality' && (
                        <>
                          <div>
                            <FieldLabel htmlFor={`dose-param-${dose.type}`}>Parameters</FieldLabel>
                            <input
                              id={`dose-param-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} parameters`}
                              value={dose.parameters ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { parameters: e.target.value || undefined })
                              }
                              placeholder="e.g. 1 MHz, 1.5 W/cm², cont."
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div>
                            <FieldLabel htmlFor={`dose-dur-${dose.type}`}>Duration</FieldLabel>
                            <input
                              id={`dose-dur-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} duration`}
                              value={dose.duration ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { duration: e.target.value || undefined })
                              }
                              placeholder="e.g. 10 mins"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div>
                            <FieldLabel htmlFor={`dose-loc-${dose.type}`}>Location</FieldLabel>
                            <input
                              id={`dose-loc-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} location`}
                              value={dose.location ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { location: e.target.value || undefined })
                              }
                              placeholder="e.g. Right lateral epicondyle"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div className="flex items-end pb-1">
                            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--ink)]">
                              <input
                                type="checkbox"
                                disabled={readOnly}
                                checked={Boolean(dose.contraindicationsChecked)}
                                onChange={(e) =>
                                  patchDose(dose.type, {
                                    contraindicationsChecked: e.target.checked || undefined,
                                  })
                                }
                                className="h-4 w-4 rounded border-[var(--border)] accent-[var(--teal)]"
                              />
                              Contraindications screened
                            </label>
                          </div>

                          <div>
                            <FieldLabel>Patient response</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} response`}
                              disabled={readOnly}
                              value={dose.response}
                              options={RESPONSE_OPTIONS}
                              onChange={(response) => patchDose(dose.type, { response })}
                            />
                          </div>
                        </>
                      )}

                      {dose.category === 'Therapeutic exercise' && (
                        <>
                          <div>
                            <FieldLabel htmlFor={`dose-ex-${dose.type}`}>
                              Exercise / description
                            </FieldLabel>
                            <input
                              id={`dose-ex-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} exercise`}
                              value={dose.exercise ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { exercise: e.target.value || undefined })
                              }
                              placeholder="e.g. Bulgarian split squats"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <FieldLabel htmlFor={`dose-sets-${dose.type}`}>Sets</FieldLabel>
                              <input
                                id={`dose-sets-${dose.type}`}
                                type="number"
                                min={1}
                                inputMode="numeric"
                                disabled={readOnly}
                                aria-label={`${dose.type} sets`}
                                value={dose.sets ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const n = raw === '' ? undefined : Number(raw);
                                  patchDose(dose.type, {
                                    sets: n !== undefined && Number.isFinite(n) ? n : undefined,
                                  });
                                }}
                                placeholder="3"
                                className={`${assessmentInputCls} ${noSpinnerCls} font-num text-xs tabular-nums`}
                              />
                            </div>
                            <div>
                              <FieldLabel htmlFor={`dose-reps-${dose.type}`}>Reps</FieldLabel>
                              <input
                                id={`dose-reps-${dose.type}`}
                                type="number"
                                min={1}
                                inputMode="numeric"
                                disabled={readOnly}
                                aria-label={`${dose.type} reps`}
                                value={dose.reps ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const n = raw === '' ? undefined : Number(raw);
                                  patchDose(dose.type, {
                                    reps: n !== undefined && Number.isFinite(n) ? n : undefined,
                                  });
                                }}
                                placeholder="10"
                                className={`${assessmentInputCls} ${noSpinnerCls} font-num text-xs tabular-nums`}
                              />
                            </div>
                          </div>

                          <div>
                            <FieldLabel htmlFor={`dose-load-${dose.type}`}>
                              Load / resistance
                            </FieldLabel>
                            <input
                              id={`dose-load-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} load`}
                              value={dose.load ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { load: e.target.value || undefined })
                              }
                              placeholder="e.g. 5 kg dumbbells"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div>
                            <FieldLabel>RPE / intensity</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} RPE`}
                              disabled={readOnly}
                              value={dose.rpe !== undefined ? String(dose.rpe) : undefined}
                              options={RPE_OPTIONS}
                              onChange={(v) =>
                                patchDose(dose.type, { rpe: v ? Number(v) : undefined })
                              }
                            />
                          </div>

                          <div className="tab:col-span-2">
                            <FieldLabel>Assistance level</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} assistance`}
                              disabled={readOnly}
                              value={dose.assistance}
                              options={ASSISTANCE_OPTIONS}
                              onChange={(assistance) => patchDose(dose.type, { assistance })}
                            />
                          </div>

                          <div>
                            <FieldLabel>Patient response</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} response`}
                              disabled={readOnly}
                              value={dose.response}
                              options={RESPONSE_OPTIONS}
                              onChange={(response) => patchDose(dose.type, { response })}
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Grouped "+ more" toggles (Manual / Modalities / Exercise) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <InlinePlusToggle
            open={openManual}
            label="Manual"
            count={manualCount}
            disabled={readOnly}
            onToggle={() => setOpenManual((v) => !v)}
          />
          <InlinePlusToggle
            open={openModalities}
            label="Modalities"
            count={modalityCount}
            disabled={readOnly}
            onToggle={() => setOpenModalities((v) => !v)}
          />
          <InlinePlusToggle
            open={openExercises}
            label="Exercise"
            count={exerciseCount}
            disabled={readOnly}
            onToggle={() => setOpenExercises((v) => !v)}
          />
        </div>

        {openManual && (
          <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <FieldLabel>All manual therapy</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {MANUAL_CHIPS.map((name) => (
                <ChipButton
                  key={name}
                  selected={selectedTypes.has(name)}
                  disabled={readOnly}
                  onClick={() => toggleTreatment('Manual therapy', name)}
                >
                  {name}
                </ChipButton>
              ))}
            </div>
            {!readOnly && (
              <div className="flex items-center gap-2 border-t border-[var(--border)]/60 pt-2.5">
                <input
                  type="text"
                  aria-label="Other manual therapy"
                  value={customDrafts['Manual therapy']}
                  onChange={(e) =>
                    setCustomDrafts((prev) => ({ ...prev, 'Manual therapy': e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTreatment('Manual therapy');
                    }
                  }}
                  placeholder="+ Other treatment (e.g. Cupping, IASTM)"
                  className={`${assessmentInputCls} text-xs`}
                />
                <Button
                  type="button"
                  onClick={() => addCustomTreatment('Manual therapy')}
                  className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
                >
                  Add
                </Button>
              </div>
            )}
          </div>
        )}

        {openModalities && (
          <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <FieldLabel>All modalities</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {MODALITY_CHIPS.map((name) => (
                <ChipButton
                  key={name}
                  selected={selectedTypes.has(name)}
                  disabled={readOnly}
                  onClick={() => toggleTreatment('Modality', name)}
                >
                  {name}
                </ChipButton>
              ))}
            </div>
            {!readOnly && (
              <div className="flex items-center gap-2 border-t border-[var(--border)]/60 pt-2.5">
                <input
                  type="text"
                  aria-label="Other modality"
                  value={customDrafts.Modality}
                  onChange={(e) =>
                    setCustomDrafts((prev) => ({ ...prev, Modality: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTreatment('Modality');
                    }
                  }}
                  placeholder="+ Other treatment (e.g. CPM, Cryocuff)"
                  className={`${assessmentInputCls} text-xs`}
                />
                <Button
                  type="button"
                  onClick={() => addCustomTreatment('Modality')}
                  className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
                >
                  Add
                </Button>
              </div>
            )}
          </div>
        )}

        {openExercises && (
          <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <FieldLabel>All therapeutic exercises</FieldLabel>
            <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
              {EXERCISE_GROUPS.map((grp) => (
                <div key={grp.label}>
                  <div className="mb-1 text-[11px] font-semibold text-[var(--muted)]">
                    {grp.label}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {grp.items.map((name) => (
                      <ChipButton
                        key={name}
                        selected={selectedTypes.has(name)}
                        disabled={readOnly}
                        onClick={() => toggleTreatment('Therapeutic exercise', name)}
                      >
                        {name}
                      </ChipButton>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {!readOnly && (
              <div className="flex items-center gap-2 border-t border-[var(--border)]/60 pt-2.5">
                <input
                  type="text"
                  aria-label="Other therapeutic exercise"
                  value={customDrafts['Therapeutic exercise']}
                  onChange={(e) =>
                    setCustomDrafts((prev) => ({
                      ...prev,
                      'Therapeutic exercise': e.target.value,
                    }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTreatment('Therapeutic exercise');
                    }
                  }}
                  placeholder="+ Other treatment (e.g. Hydrotherapy, Tilt table)"
                  className={`${assessmentInputCls} text-xs`}
                />
                <Button
                  type="button"
                  onClick={() => addCustomTreatment('Therapeutic exercise')}
                  className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
                >
                  Add
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Response to treatment (session-level) */}
      <div className="border-t border-[var(--border)]/60 pt-3">
        <FieldLabel>Response to treatment</FieldLabel>
        <SegmentedChoice
          ariaLabel="Response to treatment"
          disabled={readOnly}
          value={sessionResp}
          options={RESPONSE_OPTIONS}
          onChange={setSessionResponse}
        />
      </div>

      {/* "+ Load management" — opens automatically for post-op templates, never auto-fills */}
      <div className="space-y-2.5 border-t border-[var(--border)]/60 pt-3">
        {!readOnly && (
          <InlinePlusToggle
            open={loadOpen}
            label="Load management"
            count={loadCount}
            onToggle={() => setManualLoadOpen(!loadOpen)}
          />
        )}

        {loadOpen && (
          <div
            data-testid="load-management-panel"
            className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                Load management
              </span>
              {!readOnly && (
                <Button
                  type="button"
                  onClick={() => setShowAllLoadFields((v) => !v)}
                  className="text-xs font-medium text-[var(--teal)] hover:underline"
                >
                  {showAllLoadFields ? 'Fewer load fields' : '+ All load fields'}
                </Button>
              )}
            </div>

            {/* Lower-limb / general weight-bearing, ROM limit, brace */}
            <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
              <div>
                <FieldLabel>Weight-bearing status</FieldLabel>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Weight-bearing status">
                  {WB_OPTIONS.map((wb) => (
                    <ChipButton
                      key={wb}
                      selected={tx.loadManagement?.weightBearing === wb}
                      disabled={readOnly}
                      onClick={() =>
                        patchLoad({
                          weightBearing: tx.loadManagement?.weightBearing === wb ? undefined : wb,
                        })
                      }
                    >
                      {wb}
                    </ChipButton>
                  ))}
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="lm-rom-limit">ROM limit</FieldLabel>
                <input
                  id="lm-rom-limit"
                  type="text"
                  disabled={readOnly}
                  value={tx.loadManagement?.romLimit ?? ''}
                  onChange={(e) => patchLoad({ romLimit: e.target.value || undefined })}
                  placeholder="e.g. 0–110° pain-free"
                  className={`${assessmentInputCls} text-xs`}
                />
              </div>

              <div>
                <FieldLabel htmlFor="lm-brace">Brace</FieldLabel>
                <input
                  id="lm-brace"
                  type="text"
                  disabled={readOnly}
                  value={tx.loadManagement?.brace ?? ''}
                  onChange={(e) => patchLoad({ brace: e.target.value || undefined })}
                  placeholder="e.g. hinged knee brace locked 0–90°"
                  className={`${assessmentInputCls} text-xs`}
                />
              </div>

              <div>
                <FieldLabel htmlFor="lm-restrictions">Restrictions</FieldLabel>
                <input
                  id="lm-restrictions"
                  type="text"
                  disabled={readOnly}
                  value={tx.loadManagement?.restrictions ?? ''}
                  onChange={(e) => patchLoad({ restrictions: e.target.value || undefined })}
                  placeholder="e.g. no lifting over 5 kg for 6 weeks"
                  className={`${assessmentInputCls} text-xs`}
                />
              </div>
            </div>

            {/* Upper-limb / shoulder load fields */}
            {(isShoulderCtx || hasShoulderData || showAllLoadFields) && (
              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)]/60 pt-3 tab:grid-cols-2">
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

                <div className="tab:col-span-2">
                  <FieldLabel htmlFor="lm-lift-cap">Lifting / weight cap</FieldLabel>
                  <input
                    id="lm-lift-cap"
                    type="text"
                    disabled={readOnly}
                    value={tx.loadManagement?.liftCap ?? ''}
                    onChange={(e) => patchLoad({ liftCap: e.target.value || undefined })}
                    placeholder="e.g. No lifting > 1 kg, no pushed weight"
                    className={`${assessmentInputCls} text-xs`}
                  />
                </div>
              </div>
            )}

            {/* Tendon / load-monitoring fields */}
            {(isTendonCtx || hasTendonData || showAllLoadFields) && (
              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)]/60 pt-3 tab:grid-cols-2">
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

                <div>
                  <FieldLabel htmlFor="lm-volume-cap">Load / volume cap</FieldLabel>
                  <input
                    id="lm-volume-cap"
                    type="text"
                    disabled={readOnly}
                    value={tx.loadManagement?.volumeCap ?? ''}
                    onChange={(e) => patchLoad({ volumeCap: e.target.value || undefined })}
                    placeholder="e.g. Heavy slow 3×/wk; avoid plyos if next-day AM pain ↑"
                    className={`${assessmentInputCls} text-xs`}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* "+ Notes" — free-text treatment notes (`treatment.notes`), grows with content */}
      <div className="space-y-2 border-t border-[var(--border)]/60 pt-3">
        {!readOnly && (
          <InlinePlusToggle
            open={notesOpen}
            label="Notes"
            count={tx.notes?.trim() ? 1 : 0}
            onToggle={() => setShowNotes((v) => !v)}
          />
        )}
        {notesOpen && (
          <div>
            <FieldLabel htmlFor="tx-notes">Treatment notes</FieldLabel>
            <textarea
              ref={notesRef}
              id="tx-notes"
              rows={2}
              disabled={readOnly}
              value={tx.notes ?? ''}
              onChange={(e) => setTreatmentNotes(e.target.value)}
              placeholder="e.g. Tolerated well; stairs less painful after taping"
              className={`${assessmentInputCls} field-sizing-content min-h-[3.25rem] max-h-36 resize-none overflow-y-auto`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
