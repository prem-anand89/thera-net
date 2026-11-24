import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { secondarySentence } from '@/domain/assessment/sentences/secondary';
import { historySentence } from '@/domain/assessment/sentences/history';
import { safetySentence } from '@/domain/assessment/sentences/safety';
import { objectiveSentence } from '@/domain/assessment/sentences/objective';
import { impressionSentence } from '@/domain/assessment/sentences/impression';
import { interventionSentence } from '@/domain/assessment/sentences/intervention';
import { planSentence } from '@/domain/assessment/sentences/plan';

type Writer = (p: AssessmentPayloadV14, mode: 'fold' | 'print') => string;

const SECTIONS: readonly (readonly [string, readonly Writer[]])[] = [
  ['Chief complaint', [chiefComplaintSentence, secondarySentence]],
  ['History', [historySentence]],
  ['Safety', [safetySentence]],
  ['Objective', [objectiveSentence]],
  ['Impression', [impressionSentence]],
  ['Treatment', [interventionSentence]],
  ['Plan', [planSentence]],
];

/**
 * Interim print body for a v1.4 Assessment: each section as the same sentences the editor
 * folds into (print mode), empty sections left out. The full print layout is P5; this keeps
 * a pilot clinic's note printable (and the old layout from reading fields that v1.4 does not have).
 * A therapist's edited wording (`narrativeOverrides`) wins over the generated text.
 */
export function AssessmentPrintBody({ payload }: { payload: AssessmentPayloadV14 }) {
  const overrides = payload.narrativeOverrides ?? {};
  const OVERRIDE_KEY: Record<string, keyof typeof overrides> = {
    'Chief complaint': 'sec-chief-complaint',
    History: 'sec-history',
    Safety: 'sec-safety-checkpoint',
    Impression: 'sec-clinical-impression',
    Plan: 'sec-plan-goals',
  };
  const rows = SECTIONS.map(([title, writers]) => {
    const key = OVERRIDE_KEY[title];
    const edited = key ? overrides[key]?.text?.trim() : '';
    const text = edited || writers.map((w) => w(payload, 'print')).filter(Boolean).join(' ');
    return [title, text] as const;
  }).filter(([, text]) => text);

  return (
    <>
      {rows.map(([title, text]) => (
        <section key={title} className="mt-5 break-inside-avoid">
          <h2 className="border-b border-[var(--border)] pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            {title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink)]">{text}</p>
        </section>
      ))}
    </>
  );
}
