import { useContext, useId, useMemo, useState } from 'react';
import { QuickViewContext } from './QuickView';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { clinicToday } from '@/domain/clinicRegion';
import { unlockedPacks, type PacksPatient } from '@/domain/sports/packs';
import {
  bmiOf, hasVitalsData, parseVital, setVitalsField, vitalsEntryShown, VITALS_RANGES, type VitalsFieldKey,
} from '@/domain/sports/vitals';
import { assessmentInputCls, Block, FieldRow, InlinePlusToggle, noSpinnerCls } from './AssessmentControls';

const numCls = `${assessmentInputCls} ${noSpinnerCls} min-h-11 w-24 text-center tabular-nums`;

/**
 * Vitals & body (Objective): weight, height, waist, resting HR, BP and SpO2. BMI is derived on screen, never stored.
 * Behind a "+ Vitals & body" chip; open from the start when the Sport or Check-up pack is unlocked or when the note
 * already holds readings. Numbers are stored as numbers and an emptied box removes its key; an out-of-range figure
 * shows a message and is not written. Vitals go in the entry dated the note's own day.
 */
export function VitalsBodyBlock({
  payload,
  onChange,
  readOnly,
  patient,
  previous,
  today,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  patient?: PacksPatient | null;
  previous?: AssessmentPayloadV14 | null;
  today?: string;
}) {
  const uid = useId();
  const date = today ?? clinicToday({});
  const gh = payload.generalHealth;
  const hasData = hasVitalsData(gh);
  const packOpen = useMemo(
    () => unlockedPacks(payload, patient ?? null, previous).some((p) => p.id === 'sport' || p.id === 'checkup'),
    [payload, patient, previous],
  );
  const [openChoice, setOpenChoice] = useState<boolean | null>(null);
  const quick = useContext(QuickViewContext);
  const open = openChoice ?? ((!quick && packOpen) || hasData);
  const [drafts, setDrafts] = useState<Partial<Record<VitalsFieldKey, string>>>({});
  const [errors, setErrors] = useState<Partial<Record<VitalsFieldKey, string>>>({});

  if (readOnly && !hasData) return null;

  const entry = vitalsEntryShown(gh, date);
  const stored = (k: VitalsFieldKey): number | undefined =>
    k === 'weightKg' || k === 'heightCm' || k === 'waistCm' ? gh?.[k] : entry?.[k];
  const shown = (k: VitalsFieldKey): string => drafts[k] ?? (stored(k) !== undefined ? String(stored(k)) : '');

  function edit(k: VitalsFieldKey, text: string) {
    setDrafts((d) => ({ ...d, [k]: text }));
    const parsed = parseVital(k, text);
    setErrors((e) => {
      const { [k]: _old, ...rest } = e;
      void _old;
      return parsed.error ? { ...rest, [k]: parsed.error } : rest;
    });
    if (parsed.error) return;
    onChange((prev) => {
      const next = setVitalsField(prev.generalHealth, k, parsed.value, date);
      const { generalHealth: _g, ...rest } = prev;
      void _g;
      return next ? { ...rest, generalHealth: next } : rest;
    });
  }

  const bmi = bmiOf(gh?.weightKg, gh?.heightCm);
  const field = (k: VitalsFieldKey, label: string, step = '1') => (
    <input
      id={`${uid}-${k}`}
      type="number"
      inputMode="decimal"
      step={step}
      min={VITALS_RANGES[k].min}
      max={VITALS_RANGES[k].max}
      aria-label={label}
      aria-invalid={errors[k] ? true : undefined}
      disabled={readOnly}
      className={numCls}
      value={shown(k)}
      onChange={(e) => edit(k, e.target.value)}
    />
  );
  const err = (...keys: VitalsFieldKey[]) =>
    keys.map((k) =>
      errors[k] ? (
        <p key={k} role="alert" className="mt-1 text-xs text-[var(--rust-text)]">
          {errors[k]}
        </p>
      ) : null,
    );

  return (
    <div data-testid="vitals-body" className="pb-2">
      {!readOnly && (
        <InlinePlusToggle open={open} label="Vitals & body" onToggle={() => setOpenChoice(!open)} />
      )}
      {open && (
        <Block title="Vitals & body" testId="vitals-body-block">
          <FieldRow label="Weight" htmlFor={`${uid}-weightKg`}>
            <div className="flex items-center gap-2">{field('weightKg', 'Weight (kg)', '0.1')}<span className="text-xs text-[var(--muted)]">kg</span></div>
            {err('weightKg')}
          </FieldRow>
          <FieldRow label="Height" htmlFor={`${uid}-heightCm`}>
            <div className="flex items-center gap-2">{field('heightCm', 'Height (cm)', '0.5')}<span className="text-xs text-[var(--muted)]">cm</span></div>
            {err('heightCm')}
          </FieldRow>
          <FieldRow label="BMI">
            <span data-testid="vitals-bmi" className="font-num text-sm tabular-nums text-[var(--ink)]">
              {bmi !== null ? bmi : '—'}
            </span>
            <span className="ml-2 text-xs text-[var(--muted)]">from weight and height</span>
          </FieldRow>
          <FieldRow label="Waist" htmlFor={`${uid}-waistCm`}>
            <div className="flex items-center gap-2">{field('waistCm', 'Waist (cm)', '0.5')}<span className="text-xs text-[var(--muted)]">cm</span></div>
            {err('waistCm')}
          </FieldRow>
          <FieldRow label="Resting HR" htmlFor={`${uid}-heartRate`}>
            <div className="flex items-center gap-2">{field('heartRate', 'Resting heart rate (bpm)')}<span className="text-xs text-[var(--muted)]">bpm</span></div>
            {err('heartRate')}
          </FieldRow>
          <FieldRow label="BP">
            <div className="flex items-center gap-2">
              {field('bpSystolic', 'Blood pressure systolic')}
              <span aria-hidden="true">/</span>
              {field('bpDiastolic', 'Blood pressure diastolic')}
              <span className="text-xs text-[var(--muted)]">mmHg</span>
            </div>
            {err('bpSystolic', 'bpDiastolic')}
          </FieldRow>
          <FieldRow label="SpO₂" htmlFor={`${uid}-o2Saturation`}>
            <div className="flex items-center gap-2">{field('o2Saturation', 'SpO₂ (%)')}<span className="text-xs text-[var(--muted)]">%</span></div>
            {err('o2Saturation')}
          </FieldRow>
        </Block>
      )}
    </div>
  );
}
