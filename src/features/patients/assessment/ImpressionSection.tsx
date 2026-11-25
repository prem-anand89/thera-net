import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import { keyFindings } from '@/domain/assessment/keyFindings';
import type {
  AssessmentPayloadV14,
  ImpressionV14,
  TemplateIdV14,
} from '@/domain/assessment/payload';
import {
  assessmentInputCls,
  FieldLabel,
  InlinePlusToggle,
  SegmentedChoice,
} from './AssessmentControls';
import { extractPostureFindings, formatMovementFaults } from './objectiveCatalogs';
import type { AssessmentSectionKey } from './useAssessmentEditor';

const TEMPLATE_DISPLAY: Readonly<Record<TemplateIdV14, string>> = {
  'postop-tkr': 'Post-op Total Knee Replacement (TKR)',
  'postop-acl': 'Post-op ACL Reconstruction',
  'postop-thr': 'Post-op Total Hip Replacement (THR)',
  'postop-rc': 'Post-op Rotator Cuff Repair',
  'postop-labral': 'Post-op Bankart / SLAP Repair',
  'postop-lumbar': 'Post-op Lumbar Discectomy / Microdiscectomy',
  'postop-achilles': 'Post-op Achilles Tendon Repair',
};

const IRRITABILITY_OPTIONS = [
  { key: 'Low' as const, label: 'Low' },
  { key: 'Moderate' as const, label: 'Moderate' },
  { key: 'High' as const, label: 'High' },
] as const;

const PROGNOSIS_OPTIONS = [
  { key: 'Favorable' as const, label: 'Favorable' },
  { key: 'Guarded' as const, label: 'Guarded' },
  { key: 'Poor' as const, label: 'Poor' },
] as const;

function hasAnyImpressionData(imp?: ImpressionV14): boolean {
  if (!imp) return false;
  return Boolean(
    imp.workingDiagnosis?.trim() ||
      imp.irritability ||
      imp.prognosis ||
      imp.precautions?.trim() ||
      imp.reasoning?.trim(),
  );
}

export function ImpressionSection({
  payload,
  onChange,
  readOnly,
  onJump,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  onJump?: (key: AssessmentSectionKey) => void;
}) {
  const imp = payload.impression;
  const [showPrecautions, setShowPrecautions] = useState(false);
  const [showReasoning, setShowReasoning] = useState(false);

  const findings = useMemo(() => keyFindings(payload), [payload]);
  const observedLine = useMemo(() => {
    const posture = extractPostureFindings(payload.objective);
    const faults = formatMovementFaults(payload.objective.functionalScreen);
    return [posture.length ? posture.join(', ') : '', faults].filter(Boolean).join(' · ');
  }, [payload.objective]);
  const templateLabel = payload.template?.id ? TEMPLATE_DISPLAY[payload.template.id] : '';

  const precautionsOpen = showPrecautions || Boolean(imp?.precautions?.trim());
  const reasoningOpen = showReasoning || Boolean(imp?.reasoning?.trim());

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

  return (
    <div className="space-y-4">
      {/* Read-only Key Findings strip from Chief complaint & Objective */}
      {findings.length > 0 && (
        <div
          data-testid="impression-key-findings"
          className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[var(--paper)] px-2.5 py-2"
        >
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            Key findings
          </span>
          {findings.slice(0, 12).map((f, i) => (
            <Button
              key={`${f.kind}-${i}`}
              type="button"
              onClick={() => onJump?.(f.kind === 'subj' ? 'chiefComplaint' : 'objective')}
              title="Jump to where this was entered"
              className="font-num rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
            >
              {f.text}
            </Button>
          ))}
          {findings.length > 12 && (
            <span className="text-[11px] text-[var(--muted)]">+{findings.length - 12} more</span>
          )}
        </div>
      )}

      {/* Read-only Observed line (posture / alignment & movement faults); tap jumps to Objective */}
      {observedLine && (
        <Button
          type="button"
          data-testid="impression-observed"
          onClick={() => onJump?.('objective')}
          title="Jump to Objective"
          className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-lg bg-[var(--paper)] px-2.5 py-1.5 text-left text-xs transition-colors hover:ring-1 hover:ring-[var(--teal)]"
        >
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
            Observed
          </span>
          <span className="text-[var(--ink)]">{observedLine}</span>
        </Button>
      )}

      {/* Working diagnosis + read-only condition template badge */}
      <div>
        <FieldLabel
          htmlFor="imp-working-diagnosis"
          action={
            templateLabel ? (
              <span
                data-testid="impression-template-badge"
                className="inline-flex items-center rounded-full border border-[var(--teal)]/35 bg-[var(--teal-light)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--teal-strong)]"
              >
                {templateLabel}
              </span>
            ) : undefined
          }
        >
          Working diagnosis
        </FieldLabel>
        <input
          id="imp-working-diagnosis"
          type="text"
          disabled={readOnly}
          value={imp?.workingDiagnosis ?? ''}
          onChange={(e) => patchImpression({ workingDiagnosis: e.target.value || undefined })}
          placeholder="e.g. Subacromial impingement, Stage II"
          className={assessmentInputCls}
        />
      </div>

      {/* Irritability & Prognosis */}
      <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)]/60 pt-3 tab:grid-cols-2">
        <div>
          <FieldLabel>Irritability</FieldLabel>
          <SegmentedChoice
            ariaLabel="Irritability"
            disabled={readOnly}
            value={imp?.irritability}
            options={IRRITABILITY_OPTIONS}
            onChange={(irritability) => patchImpression({ irritability })}
          />
        </div>
        <div>
          <FieldLabel>Prognosis</FieldLabel>
          <SegmentedChoice
            ariaLabel="Prognosis"
            disabled={readOnly}
            value={imp?.prognosis}
            options={PROGNOSIS_OPTIONS}
            onChange={(prognosis) => patchImpression({ prognosis })}
          />
        </div>
      </div>

      {/* "+ Precautions" — single home of precautions (`impression.precautions`), opens directly below */}
      <div className="space-y-2 border-t border-[var(--border)]/60 pt-3">
        {!readOnly && (
          <InlinePlusToggle
            open={precautionsOpen}
            label="Precautions"
            count={imp?.precautions?.trim() ? 1 : 0}
            onToggle={() => setShowPrecautions((v) => !v)}
          />
        )}
        {precautionsOpen && (
          <div>
            <FieldLabel htmlFor="imp-precautions" hint="shown in header &amp; Visit Snapshot">
              Precautions / contraindications
            </FieldLabel>
            <input
              id="imp-precautions"
              type="text"
              disabled={readOnly}
              value={imp?.precautions ?? ''}
              onChange={(e) => patchImpression({ precautions: e.target.value || undefined })}
              placeholder="e.g. Avoid deep loaded flexion; monitor for neuro signs"
              className={assessmentInputCls}
            />
          </div>
        )}
      </div>

      {/* "+ Reasoning & differential" — opens directly below */}
      <div className="space-y-2 border-t border-[var(--border)]/60 pt-3">
        {!readOnly && (
          <InlinePlusToggle
            open={reasoningOpen}
            label="Reasoning & differential"
            count={imp?.reasoning?.trim() ? 1 : 0}
            onToggle={() => setShowReasoning((v) => !v)}
          />
        )}
        {reasoningOpen && (
          <div>
            <FieldLabel htmlFor="imp-reasoning">Reasoning &amp; differential</FieldLabel>
            <textarea
              id="imp-reasoning"
              rows={3}
              disabled={readOnly}
              value={imp?.reasoning ?? ''}
              onChange={(e) => patchImpression({ reasoning: e.target.value || undefined })}
              placeholder="e.g. Joint-line tenderness and morning stiffness favour OA; r/o meniscal tear"
              className={assessmentInputCls}
            />
          </div>
        )}
      </div>
    </div>
  );
}
