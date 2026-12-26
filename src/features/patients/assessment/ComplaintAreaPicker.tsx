/**
 * Side · Region · Location of a complaint (owner, 2026-12-26), shared by the chief complaint and each secondary
 * complaint. One list is open at a time and they open by themselves: the four body parts are there from the start,
 * picking a region folds them and opens its Location, and touching anything else on the page folds both.
 * The first region is the main one. A region that is not next to the others, or would pass 3 segments, asks first.
 * `RadiatesToRow` is the "Radiates to" drawer.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/components/Button';
import { AREA_SPOT_OPTIONS, cleanSpot, spotWords } from '@/domain/assessment/areaSpots';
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
  type AreaSpot,
  type ComplaintAreaKey,
  type ComplaintSiteV14,
  type Side,
} from '@/domain/assessment/payload';
import { ChipButton, SegmentedChoice } from './AssessmentControls';

export interface OffChainAction {
  label: string;
  onClick: (area: ComplaintAreaKey) => void;
}

const SIDE_TEXT: Readonly<Record<Side, string>> = { Left: 'L', Right: 'R', Bilateral: 'Bil', Central: 'C', 'N/A': 'N/A' };
const smallBtn =
  'inline-flex min-h-8 items-center rounded-full px-2.5 text-xs font-medium transition-colors disabled:opacity-50';
const linkBtn = 'min-h-8 rounded px-1.5 text-xs font-medium';
const boxCls = 'flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border bg-[var(--surface)] px-3 py-1.5 text-left text-label';
const miniLabel = 'text-xs font-semibold text-[var(--ink)]';
/** On a phone Region fills the row beside Side and Location has its own; from iPad up all three share one row. */
const regionCls = 'min-w-0 flex-1 tab:w-60 tab:flex-none';
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const toggled = <T,>(list: readonly T[] | undefined, x: T): T[] => (list?.includes(x) ? list.filter((y) => y !== x) : [...(list ?? []), x]);

/** The one open list: the region list of row `index` (one past the last = a new region), or an area's locations. */
type OpenList = { list: 'region'; index: number } | { list: 'location'; area: ComplaintAreaKey } | null;

export function ComplaintAreaPicker({
  label,
  sideLabel,
  side,
  sides,
  areas,
  areaSpots,
  radiatesTo,
  disabled,
  onSideChange,
  onAreasChange,
  onSpotChange,
  offChainActions,
}: {
  /** Accessible name of the picker ("Complaint areas", "Secondary complaint 1 areas"). */
  label: string;
  /** Accessible name of the side buttons ("Side", "Secondary complaint 1 side"). */
  sideLabel: string;
  side: Side | undefined;
  sides: readonly Side[];
  areas: readonly ComplaintAreaKey[];
  areaSpots: ComplaintSiteV14['areaSpots'];
  /** Destinations that count toward the 3-segment cap (only while Radiating pain is selected). */
  radiatesTo: readonly ComplaintAreaKey[];
  disabled?: boolean;
  onSideChange: (side: Side | undefined) => void;
  onAreasChange: (next: ComplaintAreaKey[]) => void;
  onSpotChange: (area: ComplaintAreaKey, spot: AreaSpot | undefined) => void;
  /** Offered when a tapped area cannot join this complaint (e.g. "Add as secondary complaint"). */
  offChainActions: readonly OffChainAction[];
}) {
  const root = useRef<HTMLDivElement>(null);
  const [openState, setOpen] = useState<OpenList>(null);
  const [group, setGroup] = useState<ComplaintAreaGroup | null>(null);
  const [blocked, setBlocked] = useState<{ area: ComplaintAreaKey; why: 'cap' | 'chain'; next: ComplaintAreaKey } | null>(null);
  const [bridge, setBridge] = useState<ComplaintAreaKey | null>(null);
  // Nothing chosen yet: the body parts stay in view.
  const open: OpenList = areas.length ? openState : { list: 'region', index: 0 };
  const regionOpen = (i: number) => open?.list === 'region' && open.index === i;
  const adding = areas.length > 0 && regionOpen(areas.length);

  // Moving on to anything else folds the open list. It waits for the click (folding earlier would slide the tapped
  // button away from the finger), then scrolls by what the page moved so that button stays put.
  const isOpen = openState !== null;
  useEffect(() => {
    if (!isOpen) return;
    const outside = (t: EventTarget | null): t is Element => t instanceof Element && !root.current?.contains(t) && t.isConnected;
    const onClick = (e: MouseEvent) => {
      const el = e.target;
      if (!outside(el)) return;
      const before = el.getBoundingClientRect().top;
      flushSync(() => setOpen(null));
      if (!el.isConnected) return;
      const moved = el.getBoundingClientRect().top - before;
      if (Math.abs(moved) > 1) window.scrollBy(0, moved);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && outside(e.target)) setOpen(null);
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keyup', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keyup', onKey);
    };
  }, [isOpen]);

  function openRegion(index: number) {
    setBlocked(null);
    setBridge(null);
    if (areas.length && regionOpen(index)) {
      setOpen(null);
      return;
    }
    const near = areas[index] ?? areas[0];
    setGroup(near ? COMPLAINT_AREAS[near].group : null);
    setOpen({ list: 'region', index });
  }

  function remove(k: ComplaintAreaKey) {
    setBlocked(null);
    if (!canRemoveArea(areas, k).ok) {
      setBridge(k);
      return;
    }
    setBridge(null);
    setOpen(null);
    setGroup(null);
    onAreasChange(areas.filter((a) => a !== k));
  }

  function pick(index: number, k: ComplaintAreaKey) {
    setBridge(null);
    const showLocation = () => {
      const { faces, spots } = AREA_SPOT_OPTIONS[k];
      setOpen(faces.length || spots.length ? { list: 'location', area: k } : null);
      // The tapped button is gone: keyboard and screen-reader users carry on from the region's Location.
      window.requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-location="${k}"]`)?.focus({ preventScroll: true }));
    };
    if (areas[index] === k) {
      setBlocked(null);
      showLocation();
      return;
    }
    // Another region in this row's place: checked against the ones that stay. A lone region takes its radiation with it.
    const others = areas.filter((_, i) => i !== index);
    const check = canAddArea(others, others.length ? radiatesTo : [], k);
    if (!check.ok) {
      setBlocked({ area: k, why: check.why, next: others[0] ?? k });
      return;
    }
    setBlocked(null);
    const next = [...areas];
    next[index] = k;
    onAreasChange(next);
    showLocation();
  }

  // The body parts are a small joined bar (like Onset) and the regions pills (like Primary symptoms): only one list is
  // ever open, so the pills never stack on other pills.
  function regionList(index: number) {
    return (
      <div className="space-y-2">
        <div
          className="grid grid-cols-4 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] tab:inline-flex tab:w-fit"
          role="tablist"
          aria-label={`${label} body part`}
        >
          {COMPLAINT_AREA_GROUPS.map((g) => (
            <Button
              key={g.key}
              type="button"
              role="tab"
              aria-selected={g.key === group}
              onClick={() => setGroup(g.key === group ? null : g.key)}
              className={`min-h-9 border-l border-[var(--border)] px-1 text-xs font-medium leading-tight transition-colors first:border-l-0 tab:px-3 tab:text-label ${
                g.key === group ? 'bg-[var(--teal-mid)] text-white' : 'text-[#5c6469] hover:bg-[var(--paper)] hover:text-[var(--ink)]'
              }`}
            >
              {g.label}
            </Button>
          ))}
        </div>
        {group && (
          <div className="flex flex-wrap gap-1.5" role="tabpanel">
            {COMPLAINT_AREA_KEYS.filter((k) => COMPLAINT_AREAS[k].group === group && (k === areas[index] || !areas.includes(k))).map((k) => (
              <ChipButton key={k} selected={k === areas[index]} onClick={() => pick(index, k)}>
                {COMPLAINT_AREAS[k].label}
              </ChipButton>
            ))}
          </div>
        )}
      </div>
    );
  }

  function regionBox(index: number) {
    const k = areas[index];
    const name = k ? COMPLAINT_AREAS[k].label : '';
    const main = index === 0 && areas.length > 1;
    if (disabled) {
      return (
        <p className="flex min-h-10 items-center gap-2 text-label font-semibold text-[var(--ink)]">
          {name || '—'}
          {main && <MainTag />}
        </p>
      );
    }
    const on = regionOpen(index);
    return (
      <Button
        type="button"
        aria-expanded={on}
        aria-label={k ? `Region ${index + 1}: ${name}${main ? ', main' : ''}` : `Region ${index + 1}`}
        onClick={() => openRegion(index)}
        className={`${boxCls} ${on ? 'border-[var(--teal)] ring-1 ring-inset ring-[var(--teal)]' : 'border-[var(--border)]'}`}
      >
        <span className={`flex min-w-0 items-center gap-2 ${k ? 'font-semibold text-[var(--ink)]' : 'text-[var(--muted)]'}`}>
          {name || 'Pick below'}
          {main && <MainTag />}
        </span>
        <Caret open={on} />
      </Button>
    );
  }

  /** Make main / Remove: with several regions, or while this one's list is open (so a lone region can be taken off). */
  function regionActions(index: number) {
    const k = areas[index];
    if (disabled || !k || !(areas.length > 1 || regionOpen(index))) return null;
    const name = COMPLAINT_AREAS[k].label;
    return (
      <span className="flex">
        {index > 0 && (
          <Button
            type="button"
            aria-label={`Make ${name} the main area`}
            onClick={() => {
              setOpen(null);
              onAreasChange([k, ...areas.filter((a) => a !== k)]);
            }}
            className={`${linkBtn} text-[var(--teal)]`}
          >
            Make main
          </Button>
        )}
        <Button type="button" aria-label={`Remove ${name}`} onClick={() => remove(k)} className={`${linkBtn} text-[var(--muted)] hover:text-[var(--rust)]`}>
          Remove
        </Button>
      </span>
    );
  }

  const locationOpen = (k: ComplaintAreaKey) => open?.list === 'location' && open.area === k;
  const spotOf = (k: ComplaintAreaKey): AreaSpot => cleanSpot(areaSpots?.[k]) ?? {};
  const locationBox = (k: ComplaintAreaKey) => (
    <LocationBox area={k} spot={spotOf(k)} disabled={disabled} open={locationOpen(k)} onToggle={() => setOpen(locationOpen(k) ? null : { list: 'location', area: k })} />
  );
  /** The one list that is open for a row, under it. */
  const openList = (index: number) => {
    const k = areas[index];
    if (disabled) return null;
    if (regionOpen(index)) return regionList(index);
    return k && locationOpen(k) ? <LocationList label={label} area={k} spot={spotOf(k)} onChange={(sp) => onSpotChange(k, sp)} /> : null;
  };

  return (
    <div role="group" aria-label={label} ref={root} className="space-y-2.5">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5">
        <div data-testid="complaint-side">
          <p className={`${miniLabel} mb-1`}>Side</p>
          <div role="group" aria-label={sideLabel} className="inline-flex overflow-hidden rounded-lg border border-[var(--border)]">
            {sides.map((s) => (
              <Button
                key={s}
                type="button"
                disabled={disabled}
                aria-pressed={side === s}
                aria-label={s}
                title={s}
                onClick={() => onSideChange(side === s ? undefined : s)}
                className={`h-[2.375rem] min-w-8 border-l border-[var(--border)] px-1.5 text-xs font-bold first:border-l-0 disabled:opacity-60 ${
                  side === s ? 'bg-[var(--teal)] text-white' : 'bg-[var(--surface)] text-[var(--muted)] hover:bg-[var(--teal-light)]'
                }`}
              >
                {SIDE_TEXT[s]}
              </Button>
            ))}
          </div>
        </div>
        <div className={regionCls}>
          <Row action={regionActions(0)}>Region</Row>
          {regionBox(0)}
        </div>
        {areas[0] && locationBox(areas[0])}
      </div>
      {openList(0)}

      {areas.slice(1).map((k, n) => (
        <div key={k} className="space-y-2.5 border-t border-[var(--border)] pt-2">
          <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5">
            <div className={regionCls}>
              <Row action={regionActions(n + 1)}>Region {n + 2}</Row>
              {regionBox(n + 1)}
            </div>
            {locationBox(k)}
          </div>
          {openList(n + 1)}
        </div>
      ))}

      {!disabled && adding && (
        <div className="space-y-2 border-t border-[var(--border)] pt-2">
          <Row
            action={
              <Button type="button" onClick={() => openRegion(areas.length)} className={`${linkBtn} text-[var(--muted)]`}>
                Cancel
              </Button>
            }
          >
            Region {areas.length + 1}
          </Row>
          {regionList(areas.length)}
        </div>
      )}
      {!disabled && areas.length > 0 && !adding && (
        <Button type="button" aria-label={`Add to ${label.toLowerCase()}`} onClick={() => openRegion(areas.length)} className="min-h-8 text-xs font-medium text-[var(--teal)]">
          + Add region
        </Button>
      )}

      {blocked && (
        <div
          role="alert"
          data-testid="area-blocked"
          className="space-y-2 rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--ink)]"
        >
          <p>
            {blocked.why === 'chain'
              ? `${COMPLAINT_AREAS[blocked.area].label} is not next to ${COMPLAINT_AREAS[blocked.next].label}. One complaint covers neighbouring areas only.`
              : `One complaint covers at most ${MAX_COMPLAINT_SEGMENTS} segments.`}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {offChainActions.map((a) => (
              <Button
                key={a.label}
                type="button"
                onClick={() => {
                  setBlocked(null);
                  setOpen(null);
                  a.onClick(blocked.area);
                }}
                className={`${smallBtn} border border-[var(--teal)] bg-[var(--surface)] font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]`}
              >
                {a.label}
              </Button>
            ))}
            <Button type="button" onClick={() => setBlocked(null)} className={`${smallBtn} text-[var(--muted)] hover:text-[var(--ink)]`}>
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

const MainTag = () => <span className="rounded bg-[var(--teal-light)] px-1.5 text-hint font-semibold text-[var(--teal-strong)]">Main</span>;
const Caret = ({ open }: { open: boolean }) => (
  <span aria-hidden="true" className="text-hint text-[var(--muted)]">
    {open ? '▴' : '▾'}
  </span>
);
const Row = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="mb-1 flex min-h-4 items-center justify-between gap-2">
    <span className={miniLabel}>{children}</span>
    {action && <span className="-my-2">{action}</span>}
  </div>
);

/** The chosen places of one region, in words; opens `LocationList`. In a completed note, the words only. */
function LocationBox({
  area,
  spot,
  disabled,
  open,
  onToggle,
}: {
  area: ComplaintAreaKey;
  spot: AreaSpot;
  disabled?: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const words = cap(spotWords(area, spot));
  const listed = AREA_SPOT_OPTIONS[area].faces.length + AREA_SPOT_OPTIONS[area].spots.length > 0;
  if (disabled && !words) return null;
  return (
    <div className="min-w-0 basis-full tab:max-w-md tab:flex-1 tab:basis-0">
      <p className={`${miniLabel} mb-1`}>
        Location {!disabled && <span className="font-normal text-[var(--muted)]">Optional</span>}
      </p>
      {disabled ? (
        <p className="flex min-h-10 items-center text-label text-[var(--ink)]" data-testid="area-spots-read">
          {words}
        </p>
      ) : (
        <Button
          type="button"
          data-location={area}
          aria-expanded={open}
          aria-label={`Location, ${COMPLAINT_AREAS[area].label}${words ? `: ${words}` : ''}`}
          onClick={onToggle}
          className={`${boxCls} ${open ? 'border-[var(--teal)] ring-1 ring-inset ring-[var(--teal)]' : 'border-[var(--border)]'}`}
        >
          <span className={`min-w-0 ${words ? 'font-semibold text-[var(--ink)]' : 'text-[var(--muted)]'}`}>
            {words || (open && listed ? 'Pick any that apply' : 'Add location')}
          </span>
          <Caret open={open} />
        </Button>
      )}
    </div>
  );
}

/** Where inside one region: pills, several can be chosen, and a line to type your own. */
function LocationList({ label, area, spot, onChange }: { label: string; area: ComplaintAreaKey; spot: AreaSpot; onChange: (spot: AreaSpot) => void }) {
  const { faces, spots } = AREA_SPOT_OPTIONS[area];
  const name = COMPLAINT_AREAS[area].label;
  // A word saved from an earlier list still shows, so it can be read and removed.
  const allSpots = [...spots, ...(spot.spots ?? []).filter((s) => !spots.includes(s))];
  return (
    <div role="group" aria-label={`${label}, ${name} location`} className="flex flex-wrap items-center gap-1.5">
      {faces.map((f) => (
        <ChipButton key={f.key} selected={Boolean(spot.faces?.includes(f.key))} onClick={() => onChange({ ...spot, faces: toggled(spot.faces, f.key) })}>
          {f.label}
        </ChipButton>
      ))}
      {allSpots.map((s) => (
        <ChipButton key={s} selected={Boolean(spot.spots?.includes(s))} onClick={() => onChange({ ...spot, spots: toggled(spot.spots, s) })}>
          {s}
        </ChipButton>
      ))}
      <input
        aria-label={`${name}, other location`}
        className="min-h-8 w-44 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-label"
        placeholder="Or type your own"
        maxLength={80}
        value={spot.other ?? ''}
        onChange={(e) => onChange({ ...spot, other: e.target.value })}
      />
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
