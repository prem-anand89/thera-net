// Partner card: a Home / Inpatient visit may split differently from the clinic's own split (plan 2026-12-10, part 1).
// Each place is "same as above", "clinic keeps 100%" or its own percentages. Only the places the clinic offers show.
import { Field, inputCls } from '@/components/ui';
import type { PlaceSplitRule, PlaceSplits, TdsBasis } from '@/domain/split';

type Place = 'home' | 'ward';
const PLACE_LABEL: Record<Place, string> = { home: 'Home visits', ward: 'Inpatient' };

type Choice = 'same' | 'keep_all' | 'own';

/** The saved value: places left on "same" are dropped, and nothing left at all is null. */
export function cleanPlaceSplits(value: PlaceSplits | null | undefined): PlaceSplits | null {
  const out: PlaceSplits = {};
  for (const place of ['home', 'ward'] as const) {
    const rule = value?.[place];
    if (rule && rule.mode !== 'same') out[place] = rule;
  }
  return Object.keys(out).length ? out : null;
}

/** A typed % kept inside 0–100 (blank or not a number = 0), so a place rule can never give out more than the bill. */
export const pct0to100 = (text: string) => Math.min(100, Math.max(0, Number(text) || 0));

export function PlaceSplitFields({
  places,
  value,
  clinic,
  onChange,
}: {
  places: readonly Place[];
  value: PlaceSplits | null | undefined;
  /** The clinic's own split: where "Different split" starts from. */
  clinic: { clinicSplitPct: number; taxPct: number; tdsBasis: TdsBasis };
  onChange: (next: PlaceSplits | null) => void;
}) {
  if (places.length === 0) return null;

  function setRule(place: Place, rule: PlaceSplitRule) {
    onChange(cleanPlaceSplits({ ...(value ?? {}), [place]: rule }));
  }

  return (
    <div className="flex flex-col gap-3 sm:col-span-2" data-testid="place-splits">
      <div>
        <p className="text-label font-medium text-[var(--ink)]">Different split by place</p>
        <p className="text-hint text-[var(--muted)]">
          The split above applies to clinic (OP) visits. Choose another for places where the partner takes a different cut, or none.
        </p>
      </div>
      {places.map((place) => {
        const rule = value?.[place];
        const choice: Choice = rule?.mode ?? 'same';
        const own = rule?.mode === 'own' ? rule : null;
        return (
          <div key={place} className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3 sm:grid-cols-2">
            <Field label={PLACE_LABEL[place]} htmlFor={`place-split-${place}`}>
              <select
                id={`place-split-${place}`}
                className={inputCls}
                value={choice}
                onChange={(e) => {
                  const next = e.target.value as Choice;
                  if (next === 'own') {
                    setRule(place, {
                      mode: 'own',
                      clinicSplitPct: clinic.clinicSplitPct,
                      taxPct: clinic.taxPct,
                      tdsBasis: clinic.tdsBasis,
                    });
                  } else setRule(place, { mode: next });
                }}
              >
                <option value="same">Same as the split above</option>
                <option value="keep_all">Clinic keeps 100%</option>
                <option value="own">A different split</option>
              </select>
            </Field>
            {own && (
              <>
                <Field label="Your share %" htmlFor={`place-split-${place}-pct`}>
                  <input
                    id={`place-split-${place}-pct`}
                    type="number"
                    min={0}
                    max={100}
                    className={inputCls}
                    value={own.clinicSplitPct}
                    onChange={(e) => setRule(place, { ...own, clinicSplitPct: pct0to100(e.target.value) })}
                  />
                </Field>
                <Field label="Tax / TDS % (optional)" htmlFor={`place-split-${place}-tax`}>
                  <input
                    id={`place-split-${place}-tax`}
                    type="number"
                    min={0}
                    max={100}
                    className={inputCls}
                    placeholder="0"
                    value={own.taxPct ?? ''}
                    onChange={(e) => setRule(place, { ...own, taxPct: pct0to100(e.target.value) })}
                  />
                </Field>
                {own.taxPct > 0 && (
                  <Field label="TDS basis" htmlFor={`place-split-${place}-basis`}>
                    <select
                      id={`place-split-${place}-basis`}
                      className={inputCls}
                      value={own.tdsBasis}
                      onChange={(e) => setRule(place, { ...own, tdsBasis: e.target.value as TdsBasis })}
                    >
                      <option value="gross_bill">{own.taxPct}% on the full bill</option>
                      <option value="clinic_share">On your share only</option>
                    </select>
                  </Field>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
