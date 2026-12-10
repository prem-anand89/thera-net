import { Button } from '@/components/Button';
import { REGION_KEYS, type AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { assessmentSelectCls, ChipButton, FieldLabel, SegmentedChoice } from './AssessmentControls';

type Niggle = NonNullable<AssessmentPayloadV14['niggles']>[number];
type Change = (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;

const SIDES = [
  { key: 'Right', label: 'Right' },
  { key: 'Left', label: 'Left' },
  { key: 'Both', label: 'Both' },
] as const;

const YES_NO = [
  { key: 'yes', label: 'Yes' },
  { key: 'no', label: 'No' },
] as const;

/** The extra first-card choice "No problem: check-up". Shown above the complaint form while check-up is off. */
export function CheckupChoice({ onChange }: { onChange: Change }) {
  return (
    <div className="mb-3">
      <ChipButton
        selected={false}
        dashed
        onClick={() => onChange((prev) => ({ ...prev, checkup: true }))}
      >
        No problem: check-up
      </ChipButton>
    </div>
  );
}

/**
 * Check-up mode of the first card: the complaint fields stay in the note (untouched) but are folded behind one line,
 * and "Any niggles?" takes their place. Goals and screening tests come in a later step.
 */
export function CheckupCard({ payload, onChange, readOnly }: { payload: AssessmentPayloadV14; onChange: Change; readOnly: boolean }) {
  const niggles = payload.niggles ?? [];
  const anyOn = niggles.length > 0;

  function setNiggles(next: Niggle[]) {
    onChange((prev) => {
      const { niggles: _old, ...rest } = prev;
      void _old;
      return next.length ? { ...rest, niggles: next } : rest;
    });
  }
  function patchRow(idx: number, patch: Partial<Niggle>) {
    setNiggles(niggles.map((n, i) => (i === idx ? { ...n, ...patch } : n)));
  }

  return (
    <div data-testid="checkup-card" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--ink)]">Check-up: no problem today</p>
        {!readOnly && (
          <Button
            type="button"
            onClick={() =>
              onChange((prev) => {
                const { checkup: _c, ...rest } = prev;
                void _c;
                return rest;
              })
            }
            className="min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
          >
            There is a problem
          </Button>
        )}
      </div>

      <div>
        <FieldLabel>Any niggles?</FieldLabel>
        <div className="mt-1 flex flex-wrap gap-1.5">
          <ChipButton selected={!anyOn} disabled={readOnly || anyOn} onClick={() => undefined}>
            No
          </ChipButton>
          <ChipButton
            selected={anyOn}
            disabled={readOnly}
            onClick={() => {
              if (!anyOn) setNiggles([{ region: REGION_KEYS[0] }]);
            }}
          >
            Yes
          </ChipButton>
        </div>
      </div>

      {anyOn && (
        <ul className="space-y-2" aria-label="Niggles">
          {niggles.map((n, idx) => (
            <li
              key={idx}
              data-testid={`niggle-row-${idx}`}
              className="space-y-2 rounded-lg border border-[var(--border)] p-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Niggle region"
                  className={assessmentSelectCls}
                  value={n.region}
                  disabled={readOnly}
                  onChange={(e) => patchRow(idx, { region: e.target.value })}
                >
                  {REGION_KEYS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <SegmentedChoice
                  ariaLabel="Niggle side"
                  options={SIDES}
                  value={n.side}
                  disabled={readOnly}
                  onChange={(side) => patchRow(idx, { side })}
                />
                {!readOnly && (
                  <Button
                    type="button"
                    aria-label={`Remove niggle ${idx + 1}`}
                    onClick={() => setNiggles(niggles.filter((_, i) => i !== idx))}
                    className="ml-auto min-h-8 min-w-8 rounded-full text-[var(--muted)] hover:bg-[var(--paper)]"
                  >
                    ✕
                  </Button>
                )}
              </div>
              <div role="group" aria-label="Niggle pain 0 to 10" className="flex flex-wrap gap-1">
                {Array.from({ length: 11 }, (_, v) => (
                  <ChipButton
                    key={v}
                    selected={n.nrs === v}
                    disabled={readOnly}
                    ariaLabel={`Niggle pain ${v}`}
                    onClick={() => patchRow(idx, { nrs: n.nrs === v ? undefined : v })}
                  >
                    {v}
                  </ChipButton>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-[var(--ink)]">Affects training?</span>
                <SegmentedChoice
                  ariaLabel="Affects training"
                  options={YES_NO}
                  value={n.affectsTraining === undefined ? undefined : n.affectsTraining ? 'yes' : 'no'}
                  disabled={readOnly}
                  onChange={(v) => patchRow(idx, { affectsTraining: v === undefined ? undefined : v === 'yes' })}
                />
              </div>
            </li>
          ))}
          {!readOnly && (
            <li>
              <Button
                type="button"
                onClick={() => setNiggles([...niggles, { region: REGION_KEYS[0] }])}
                className="inline-flex min-h-8 items-center rounded-lg bg-[var(--teal-mist)] px-2.5 py-1 text-label font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-light)]"
              >
                + Add niggle
              </Button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
