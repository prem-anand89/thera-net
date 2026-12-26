/**
 * Complaint areas picker (complaint-areas plan rev 2, step 3), shared by the chief complaint and each secondary
 * complaint: group tabs → area chips, the chosen areas with ★ main / Make main / ✕, and an inline prompt when a
 * tapped area is not next to the others or would pass 3 segments. `RadiatesToRow` is the "Radiates to" drawer.
 */
import { useState } from 'react';
import { Button } from '@/components/Button';
import {
  canAddArea,
  canRemoveArea,
  COMPLAINT_AREA_GROUPS,
  COMPLAINT_AREAS,
  MAX_COMPLAINT_SEGMENTS,
  needsRadiationSide,
  radiationDestinations,
  type ComplaintAreaGroup,
} from '@/domain/assessment/complaintAreas';
import { canAddDestination } from '@/domain/assessment/complaintSiteEdit';
import {
  COMPLAINT_AREA_KEYS,
  type ComplaintAreaKey,
  type ComplaintSiteV14,
} from '@/domain/assessment/payload';
import { ChipButton, SegmentedChoice } from './AssessmentControls';

const GROUP_KEY = 'theranet.complaintAreaGroup';

function readGroup(): ComplaintAreaGroup | undefined {
  try {
    const v = window.localStorage.getItem(GROUP_KEY);
    return COMPLAINT_AREA_GROUPS.some((g) => g.key === v) ? (v as ComplaintAreaGroup) : undefined;
  } catch {
    return undefined;
  }
}

function writeGroup(g: ComplaintAreaGroup) {
  try {
    window.localStorage.setItem(GROUP_KEY, g);
  } catch {
    // storage blocked — the tab is simply not remembered
  }
}

export interface OffChainAction {
  label: string;
  onClick: (area: ComplaintAreaKey) => void;
}

const smallBtn =
  'inline-flex min-h-8 items-center rounded-full px-2.5 text-xs font-medium transition-colors disabled:opacity-50';

export function ComplaintAreaPicker({
  label,
  areas,
  radiatesTo,
  disabled,
  onAreasChange,
  offChainActions,
}: {
  /** Accessible name of the picker ("Complaint areas", "Secondary complaint 1 areas"). */
  label: string;
  areas: readonly ComplaintAreaKey[];
  /** Destinations that count toward the 3-segment cap (only while Radiating pain is selected). */
  radiatesTo: readonly ComplaintAreaKey[];
  disabled?: boolean;
  onAreasChange: (next: ComplaintAreaKey[]) => void;
  /** Offered when a tapped area cannot join this complaint (e.g. "Add as secondary complaint"). */
  offChainActions: readonly OffChainAction[];
}) {
  const [group, setGroup] = useState<ComplaintAreaGroup>(
    () => (areas[0] ? COMPLAINT_AREAS[areas[0]].group : undefined) ?? readGroup() ?? 'trunk'
  );
  const [blocked, setBlocked] = useState<{ area: ComplaintAreaKey; why: 'cap' | 'chain' } | null>(
    null
  );
  const [bridge, setBridge] = useState<ComplaintAreaKey | null>(null);
  // Once an area is chosen the list folds away, so the questions under it are not lost among the area pills.
  const [adding, setAdding] = useState(false);
  const listOpen = areas.length === 0 || adding;

  function pickGroup(g: ComplaintAreaGroup) {
    setGroup(g);
    writeGroup(g);
  }

  function remove(k: ComplaintAreaKey) {
    setBlocked(null);
    const check = canRemoveArea(areas, k);
    if (!check.ok) {
      setBridge(k);
      return;
    }
    setBridge(null);
    onAreasChange(areas.filter((a) => a !== k));
  }

  function tap(k: ComplaintAreaKey) {
    if (areas.includes(k)) {
      remove(k);
      return;
    }
    setBridge(null);
    const check = canAddArea(areas, radiatesTo, k);
    if (check.ok) {
      setBlocked(null);
      setAdding(false);
      onAreasChange([...areas, k]);
    } else {
      setBlocked({ area: k, why: check.why });
    }
  }

  function makeMain(k: ComplaintAreaKey) {
    onAreasChange([k, ...areas.filter((a) => a !== k)]);
  }

  const groupAreas = COMPLAINT_AREA_KEYS.filter((k) => COMPLAINT_AREAS[k].group === group);
  const mainLabel = areas[0] ? COMPLAINT_AREAS[areas[0]].label : '';

  return (
    <div role="group" aria-label={label} className="space-y-2">
      {areas.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${label} chosen`}>
          {areas.map((k, i) => {
            const name = COMPLAINT_AREAS[k].label;
            return (
              <li
                key={k}
                className={`inline-flex min-h-8 items-center gap-1 rounded-full border pl-3 pr-1 text-xs ${
                  i === 0
                    ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
                }`}
              >
                <span>
                  {i === 0 && (
                    <span aria-label="main area" className="mr-1">
                      ★
                    </span>
                  )}
                  {name}
                </span>
                {i > 0 && !disabled && (
                  <Button
                    type="button"
                    aria-label={`Make ${name} the main area`}
                    onClick={() => makeMain(k)}
                    className={`${smallBtn} text-[var(--teal)] hover:bg-[var(--teal-light)]`}
                  >
                    Make main
                  </Button>
                )}
                {!disabled && (
                  <Button
                    type="button"
                    aria-label={`Remove ${name}`}
                    onClick={() => remove(k)}
                    className={`${smallBtn} min-w-8 justify-center text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)]`}
                  >
                    ✕
                  </Button>
                )}
              </li>
            );
          })}
          {!disabled && (
            <li className="inline-flex">
              <Button
                type="button"
                aria-expanded={listOpen}
                aria-label={listOpen ? `Close the ${label.toLowerCase()} list` : `Add to ${label.toLowerCase()}`}
                onClick={() => {
                  setBlocked(null);
                  setAdding(!adding);
                }}
                className={`${smallBtn} text-[var(--teal)] hover:bg-[var(--teal-light)]`}
              >
                {listOpen ? 'Close' : '+ Area'}
              </Button>
            </li>
          )}
        </ul>
      )}

      {!disabled && listOpen && (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={`${label} body part`}>
            {COMPLAINT_AREA_GROUPS.map((g) => {
              const count = areas.filter((a) => COMPLAINT_AREAS[a].group === g.key).length;
              const active = g.key === group;
              return (
                <Button
                  key={g.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => pickGroup(g.key)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                  }`}
                >
                  {g.label}
                  {count > 0 && (
                    <span
                      aria-hidden="true"
                      className={`font-num rounded-full px-1.5 text-hint tabular-nums ${
                        active
                          ? 'bg-[var(--surface)] text-[var(--ink)]'
                          : 'bg-[var(--teal-light)] text-[var(--teal-strong)]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </Button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-1.5" role="tabpanel">
            {groupAreas.map((k) => (
              <ChipButton key={k} selected={areas.includes(k)} onClick={() => tap(k)}>
                {COMPLAINT_AREAS[k].label}
              </ChipButton>
            ))}
          </div>
        </>
      )}

      {blocked && (
        <div
          role="alert"
          data-testid="area-blocked"
          className="space-y-2 rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--ink)]"
        >
          <p>
            {blocked.why === 'chain'
              ? `${COMPLAINT_AREAS[blocked.area].label} is not next to ${mainLabel}. One complaint covers neighbouring areas only.`
              : `One complaint covers at most ${MAX_COMPLAINT_SEGMENTS} segments.`}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {offChainActions.map((a) => (
              <Button
                key={a.label}
                type="button"
                onClick={() => {
                  const area = blocked.area;
                  setBlocked(null);
                  setAdding(false);
                  a.onClick(area);
                }}
                className={`${smallBtn} border border-[var(--teal)] bg-[var(--surface)] font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]`}
              >
                {a.label}
              </Button>
            ))}
            <Button
              type="button"
              onClick={() => setBlocked(null)}
              className={`${smallBtn} text-[var(--muted)] hover:text-[var(--ink)]`}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {bridge && (
        <p role="status" data-testid="area-bridge" className="text-xs text-[var(--muted)]">
          {COMPLAINT_AREAS[bridge].label} joins the other areas — remove the ones beyond it first.
        </p>
      )}
    </div>
  );
}

/** "Radiates to" drawer (+ "Radiation side" when the main area is midline and the complaint has no side). */
export function RadiatesToRow({
  label,
  site,
  disabled,
  onChange,
}: {
  label: string;
  site: ComplaintSiteV14 & { side?: string };
  disabled?: boolean;
  onChange: (patch: Pick<ComplaintSiteV14, 'radiatesTo' | 'radiationSide'>) => void;
}) {
  const areas = (site.complaintAreas ?? []) as ComplaintAreaKey[];
  if (!areas.length) return null;
  const dests = (site.radiatesTo ?? []) as ComplaintAreaKey[];
  const options = radiationDestinations(areas[0], areas);
  const anyCapped = options.some((d) => !dests.includes(d) && !canAddDestination(areas, dests, d));

  return (
    <div className="space-y-2 border-l-2 border-[var(--teal)]/40 pl-3">
      <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-[var(--ink)]">Radiates to</span>
        {options.map((d) => {
          const on = dests.includes(d);
          return (
            <ChipButton
              key={d}
              selected={on}
              disabled={disabled || (!on && !canAddDestination(areas, dests, d))}
              onClick={() => {
                const next = on ? dests.filter((x) => x !== d) : [...dests, d];
                onChange({
                  radiatesTo: next.length ? next : undefined,
                  radiationSide: site.radiationSide,
                });
              }}
            >
              {COMPLAINT_AREAS[d].label}
            </ChipButton>
          );
        })}
      </div>
      {anyCapped && (
        <p className="text-xs text-[var(--muted)]">
          Greyed areas would take this complaint past {MAX_COMPLAINT_SEGMENTS} segments.
        </p>
      )}
      {needsRadiationSide(site) && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[var(--ink)]">Radiation side</span>
          <SegmentedChoice
            ariaLabel={`${label} side`}
            disabled={disabled}
            value={site.radiationSide}
            options={[
              { key: 'Left' as const, label: 'Left' },
              { key: 'Right' as const, label: 'Right' },
              { key: 'Bilateral' as const, label: 'Bilateral' },
            ]}
            onChange={(radiationSide) => onChange({ radiatesTo: site.radiatesTo, radiationSide })}
          />
        </div>
      )}
    </div>
  );
}
