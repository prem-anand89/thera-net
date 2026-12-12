import { useEffect, useMemo, useRef, useState } from 'react';
import { formatAmount, roundToRupeeHalfUp, currencySymbol } from '@/domain/money';
import { type CatalogItem, type Therapist, type UUID, type VisitItem } from '@/domain/types';
import { lineNets } from '@/domain/visitLines';
import { priceAt, type PricePlace } from '@/domain/servicePrice';
import { orderedServices, perSessionLabel, serviceSubline } from '@/domain/catalogDisplay';
import {
  applyShareChoice,
  clearShareKind,
  isValidSharePct,
  SHARE_PCT_CHIPS,
  shareCandidates,
  shareChips,
  type ShareFields,
} from '@/domain/shareChoice';
import { SearchableSelect } from '@/components/SearchableSelect';
import { ShareRing } from '@/components/ShareRing';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { formatExpiryDate, packageExpiryState } from '@/domain/packageTracking';
import { PickerMenu } from './PickerMenu';
import { IconClose } from '@/components/StatIcons';

/** A package the patient has started and not finished — what a continuation row draws on. */
export interface OpenPackage {
  packageGroupId: UUID;
  serviceCatalogId: UUID;
  serviceName: string;
  logged: number;
  packageTotal: number;
  startedOn: string;
  /** The visit the package was bought on (its first session): where its money and paid status live. */
  purchaseVisitId?: UUID;
  /** The share the package's most recent session that had one gave a colleague; the next session starts with it. */
  lastShare?: { therapistId: UUID; pct: number } | null;
  /** Last valid day, when the package has one. Past it the row and the picker say so; saving still works. */
  expiresOn?: string | null;
}

/**
 * One service row on the New Visit form (and the visit editor). Either a catalog service or, with
 * `continuation`, the next ₹0 session of an open package. `assistingTherapistId` null = the visit's
 * therapist does it.
 */
export interface DraftLine {
  key: string;
  serviceCatalogId?: UUID;
  continuation?: OpenPackage;
  assistingTherapistId: UUID | null;
  /** A colleague who helped with this service and the % of it they get (of the session's package share on a package row). */
  sessionShare?: { therapistId: UUID; pct: number } | null;
  /** The share was copied from the package's last session, not typed: the row says so until it is edited. */
  sharePrefilled?: boolean;
  /**
   * How many times the service was done in this visit (the same service twice in a day). Absent = once. It is a
   * shorthand for repeating the row: the saved visit gets that many identical service lines, so the bill, the
   * revenue shares and the invoice treat them like any other lines. Never on a package row (`changeRows` clears it).
   */
  quantity?: number;
}

/** The most times one row can be repeated. */
export const MAX_ROW_QUANTITY = 10;

/** A row's quantity as a whole number from 1 to `MAX_ROW_QUANTITY`. */
export function rowQuantity(row: DraftLine): number {
  const q = row.quantity;
  if (q === undefined || !Number.isFinite(q)) return 1;
  return Math.min(MAX_ROW_QUANTITY, Math.max(1, Math.floor(q)));
}

let keyCounter = 0;
/** A fresh React key for a new row. */
export function newDraftKey(): string {
  keyCounter += 1;
  return `row-${keyCounter}`;
}

export function emptyDraftLine(): DraftLine {
  return { key: newDraftKey(), assistingTherapistId: null };
}

export function continuationLine(pkg: OpenPackage, assistingTherapistId: UUID | null = null): DraftLine {
  const line: DraftLine = { key: newDraftKey(), continuation: pkg, assistingTherapistId };
  // A package helped over several sessions: this session starts with the last one's share (editable).
  if (pkg.lastShare && pkg.lastShare.therapistId !== assistingTherapistId) {
    line.sessionShare = pkg.lastShare;
    line.sharePrefilled = true;
  }
  return line;
}

/** A row that has a service (or package session) chosen. */
export function hasService(row: DraftLine): boolean {
  return Boolean(row.continuation || row.serviceCatalogId);
}

function catalogOf(row: DraftLine, catalog: CatalogItem[]): CatalogItem | undefined {
  const id = row.continuation?.serviceCatalogId ?? row.serviceCatalogId;
  return catalog.find((c) => c.id === id);
}

export function rowName(row: DraftLine, catalog: CatalogItem[]): string {
  return row.continuation?.serviceName ?? catalogOf(row, catalog)?.name ?? 'Service';
}

/** What the row adds to the subtotal at the visit's place (`priceAt`): ₹0 for a package session billed earlier. */
export function rowPricePaise(row: DraftLine, catalog: CatalogItem[], place: PricePlace = 'clinic'): number {
  if (row.continuation) return 0;
  const cat = catalogOf(row, catalog);
  return cat ? priceAt(cat, place) : 0;
}

/** Sum of the rows' catalog prices at the visit's place — the visit-level adjustment applies to this. */
export function draftSubtotalPaise(rows: DraftLine[], catalog: CatalogItem[], place: PricePlace = 'clinic'): number {
  return rows.reduce((sum, r) => sum + rowPricePaise(r, catalog, place) * rowQuantity(r), 0);
}

/** The package-ness rule the visit service applies: a continuation, or a service with several sessions. */
export function isPackageRow(row: DraftLine, catalog: CatalogItem[]): boolean {
  return Boolean(row.continuation) || (catalogOf(row, catalog)?.sessionCount ?? 1) > 1;
}

/** Problems a row has on its own account, by row index — checked live and again on Save. */
export function rowProblems(rows: DraftLine[], catalog: CatalogItem[]): Map<number, string> {
  const out = new Map<number, string>();
  let seenPackage = false;
  rows.forEach((r, i) => {
    if (!hasService(r)) return;
    if (isPackageRow(r, catalog)) {
      if (seenPackage) {
        out.set(i, `Only one package per visit — remove ${rowName(r, catalog)} or the other one.`);
        return;
      }
      seenPackage = true;
    }
    if (r.sessionShare && !isValidSharePct(r.sessionShare.pct)) {
      out.set(i, Number.isNaN(r.sessionShare.pct) ? 'Enter their share (1–99%).' : 'Their share must be a whole number from 1 to 99%.');
    }
  });
  return out;
}

/** The rows as visit lines, so the credit math (`autoCredits`) can run before anything is saved. */
export function draftLinesToItems(rows: DraftLine[], catalog: CatalogItem[], place: PricePlace = 'clinic'): VisitItem[] {
  const items: VisitItem[] = [];
  rows.forEach((r) => {
    const cat = catalogOf(r, catalog);
    if (!cat) return;
    // A row done several times is that many lines; the copies share the row's key up to a "#".
    for (let copy = 0; copy < rowQuantity(r); copy += 1) {
      items.push({
        id: copy === 0 ? r.key : `${r.key}#${copy + 1}`,
        clinicId: cat.clinicId,
        visitId: 'draft',
        position: items.length,
        serviceCatalogId: cat.id,
        serviceName: cat.name,
        catalogPricePaise: priceAt(cat, place),
        pricePaise: rowPricePaise(r, catalog, place),
        assistingTherapistId: r.assistingTherapistId,
        ...(r.sessionShare
          ? { sessionShareTherapistId: r.sessionShare.therapistId, sessionSharePct: r.sessionShare.pct }
          : {}),
        durationMinutes: cat.durationMinutes ?? null,
        isPackageLine: isPackageRow(r, catalog),
        deleted: false,
        updatedAt: '',
      });
    }
  });
  return items;
}

const linkBtn = 'text-xs font-medium text-[var(--teal)] hover:underline';


/** "1 session" / "3 sessions" still to use on an open package. */
function sessionsLeft(pkg: OpenPackage): string {
  const left = Math.max(0, pkg.packageTotal - pkg.logged);
  return `${left} session${left === 1 ? '' : 's'}`;
}

/**
 * The open package a purchase row would double up on: the row buys a package service (more than one session,
 * not a continuation) and the patient still has a session open on that same service.
 */
export function openSamePackage(row: DraftLine, cat: CatalogItem | undefined, openPackages: OpenPackage[]): OpenPackage | undefined {
  if (row.continuation || !cat || cat.sessionCount <= 1) return undefined;
  return openPackages.find((p) => p.serviceCatalogId === cat.id);
}

/** Focuses the picker's input when it mounts, so "Add another service" / "Change" land ready to type. */
function FocusedPicker({
  autoFocus,
  ...props
}: { autoFocus: boolean } & React.ComponentProps<typeof SearchableSelect>) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.querySelector('input')?.focus();
  }, [autoFocus]);
  return (
    <div ref={ref}>
      <SearchableSelect {...props} />
    </div>
  );
}

export interface ServiceRowsProps {
  rows: DraftLine[];
  onChange: (rows: DraftLine[]) => void;
  catalog: CatalogItem[];
  openPackages: OpenPackage[];
  therapists: Therapist[];
  /** The visit's therapist — who does a row unless "Done by" says otherwise. */
  primaryId: UUID;
  /** False for a solo clinic: no "Done by" / "Share". */
  showAssistant: boolean;
  /** Messages the page wants on specific rows (by index), shown in addition to the package rule. */
  errors: Map<number, string>;
  patientName?: string;
  quickServices?: CatalogItem[];
  /** True after a Save attempt: show every row problem, including a share whose % was never typed. */
  revealProblems?: boolean;
  /** An admin can add a service the search didn't find: opens the add form with the typed name for this row. */
  onAddService?: (name: string, rowKey: string) => void;
  /** Not an admin: the empty search says to ask one instead of offering an add. */
  askAdminToAdd?: boolean;
  /** The date being logged (expiry is judged against it, so a backdated visit isn't warned). Default today. */
  visitDate?: string;
  /** The visit's bill after any discount. When given, the "≈ amount" on a Helped % chip uses the line's NET (the bill spread pro rata, like the real credit), not its list price. */
  billPaise?: number;
  /** Where the visit is (OP 'clinic', 'home' or 'ward'): prices are that place's (`priceAt`). Default OP. */
  place?: PricePlace;
  /** Show the "× n" stepper on a one-session service row (New Visit only; the editor shows saved lines one by one). */
  allowQuantity?: boolean;
}

/**
 * The service rows: each a small card with the service, its price and an optional assisting therapist.
 * Presentational — rows in, changes out — so the visit editor can reuse it.
 */
export function ServiceRows({
  rows,
  onChange,
  catalog,
  openPackages,
  therapists,
  primaryId,
  showAssistant,
  errors,
  patientName,
  quickServices,
  revealProblems = false,
  onAddService,
  askAdminToAdd = false,
  visitDate,
  billPaise,
  place = 'clinic',
  allowQuantity = false,
}: ServiceRowsProps) {
  // Which row's service picker is open for a change, which row's assistant picker, and which to focus.
  // Each row's net of the bill (discount spread pro rata): what a Helped % is really a share of.
  const netByKey = useMemo(() => {
    if (billPaise === undefined) return null;
    // A row done several times owns several lines: its net is their sum.
    const byKey = new Map<string, number>();
    for (const [id, net] of lineNets(draftLinesToItems(rows, catalog, place), billPaise)) {
      const key = id.split('#')[0];
      byKey.set(key, (byKey.get(key) ?? 0) + net);
    }
    return byKey;
  }, [rows, catalog, billPaise, place]);
  const [changing, setChanging] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  // Rows where staff confirmed "yes, a new package" while the same one still has a session open.
  const [newPackageOk, setNewPackageOk] = useState<ReadonlySet<string>>(new Set());
  // Shares whose % box has been left at least once: only then is an empty % worth a red message.
  const [shareBlurred, setShareBlurred] = useState<ReadonlySet<string>>(new Set());

  const problems = useMemo(() => rowProblems(rows, catalog), [rows, catalog]);

  const serviceOptions = useMemo(() => {
    const packages = openPackages.map((p) => {
      const expired = packageExpiryState(p.expiresOn, visitDate) === 'expired' ? ` (expired ${formatExpiryDate(p.expiresOn!)})` : '';
      const text = `Continue: ${p.serviceName} — session ${p.logged + 1} of ${p.packageTotal} (${currencySymbol()}0)${expired}`;
      return { value: `pkg:${p.packageGroupId}`, label: text, title: text, group: 'Open packages' };
    });
    // The same order and headings as Settings → Services (`orderedServices`): named groups first, then the
    // ungrouped ones under "Other" — or one flat list with no headings when the clinic uses no groups.
    const services = orderedServices(catalog).map(({ item: i, heading }) => ({
      value: `svc:${i.id}`,
      label: `${i.name} — ${formatAmount(priceAt(i, place))}${i.sessionCount > 1 ? ` (${i.sessionCount} sessions, ${perSessionLabel(priceAt(i, place), i.sessionCount)})` : ''}`,
      title: i.name,
      subtitle: serviceSubline(i) || undefined,
      price: formatAmount(priceAt(i, place)),
      // With no groups there is no heading, except next to "Open packages": then plain services are headed "Services"
      // so they aren't read as more open packages.
      group: heading || (packages.length > 0 ? 'Services' : undefined),
    }));
    return [...packages, ...services];
  }, [openPackages, catalog, visitDate, place]);

  function update(key: string, patch: Partial<DraftLine>) {
    onChange(
      rows.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        // Typing a share (or removing it) makes it the user's own: it is no longer "same as last session".
        if ('sessionShare' in patch && !('sharePrefilled' in patch)) next.sharePrefilled = false;
        // A service can't be shared with the therapist who does it.
        const runner = next.assistingTherapistId ?? primaryId;
        if (next.sessionShare && next.sessionShare.therapistId === runner) {
          next.sessionShare = null;
        }
        return next;
      })
    );
  }

  // A change of the visit's therapist can make the shared therapist the one who does the row: drop that share.
  useEffect(() => {
    if (rows.some((r) => r.sessionShare && r.sessionShare.therapistId === (r.assistingTherapistId ?? primaryId))) {
      onChange(
        rows.map((r) =>
          r.sessionShare && r.sessionShare.therapistId === (r.assistingTherapistId ?? primaryId)
            ? { ...r, sessionShare: null }
            : r
        )
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryId, rows]);

  function pick(key: string, value: string) {
    if (value.startsWith('pkg:')) {
      const pkg = openPackages.find((p) => p.packageGroupId === value.slice(4));
      if (pkg) {
        const inherit = pkg.lastShare && pkg.lastShare.therapistId !== primaryId;
        update(key, {
          continuation: pkg,
          serviceCatalogId: undefined,
          ...(inherit ? { sessionShare: pkg.lastShare, sharePrefilled: true } : {}),
        });
      }
    } else {
      update(key, { serviceCatalogId: value.slice(4), continuation: undefined });
    }
    setChanging(null);
    setFocusKey(null);
  }

  function addRow() {
    const row = emptyDraftLine();
    setFocusKey(row.key);
    onChange([...rows, row]);
  }

  function switchToOtherService(key: string) {
    setFocusKey(key);
    update(key, { continuation: undefined, serviceCatalogId: undefined });
  }

  const hasPackageRow = rows.some((r) => r.continuation);
  const warnedInRow = rows.some((r) => openSamePackage(r, catalogOf(r, catalog), openPackages));
  const showGuardrail = openPackages.length > 0 && !hasPackageRow && !(openPackages.length === 1 && warnedInRow);
  const who = patientName ?? 'This patient';

  const availableQuickServices = useMemo(() => {
    return (quickServices ?? []).filter(
      (s) =>
        s.active &&
        // A shortcut is for the everyday paid service: not a free session, and not a second purchase of a package that is still open.
        priceAt(s, place) > 0 &&
        !(s.sessionCount > 1 && openPackages.some((p) => p.serviceCatalogId === s.id)) &&
        !rows.some((r) => r.serviceCatalogId === s.id)
    );
  }, [quickServices, rows, openPackages, place]);

  function pickQuickService(service: CatalogItem) {
    const emptyAt = rows.findIndex((r) => !hasService(r));
    const targetKey = emptyAt >= 0 ? rows[emptyAt].key : newDraftKey();
    const newLine: DraftLine = {
      key: targetKey,
      serviceCatalogId: service.id,
      assistingTherapistId: emptyAt >= 0 ? rows[emptyAt].assistingTherapistId : null,
    };
    if (emptyAt >= 0) {
      onChange(rows.map((r, i) => (i === emptyAt ? newLine : r)));
    } else {
      onChange([...rows, newLine]);
    }
  }

  return (
    <div className="space-y-3">
      <div>
        {rows.map((row, index) => {
          const named = hasService(row);
          const picking = !named || changing === row.key;
          // A share just added has no % yet: that is the next thing to type, not an error, until the box is left or Save is pressed.
          const freshShare =
            !revealProblems && row.sessionShare !== null && row.sessionShare !== undefined && Number.isNaN(row.sessionShare.pct) && !shareBlurred.has(row.key);
          const error = errors.get(index) ?? (freshShare ? undefined : problems.get(index));
          const name = rowName(row, catalog);
          const cat = catalogOf(row, catalog);
          const openSame = openSamePackage(row, cat, openPackages);
          return (
            <div
              key={row.key}
              data-testid={`service-row-${index}`}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                // Inside a dialog (Edit visit) Escape closes the open picker only, not the whole dialog.
                if (changing === row.key || !named) e.stopPropagation();
                setChanging(null);
              }}
              className={
                error
                  ? `${index > 0 ? 'mt-2 ' : ''}rounded-lg border border-[var(--rust)] p-2.5 transition-all`
                  : `${index > 0 ? 'border-t border-[var(--border)] pt-3 mt-3' : ''} transition-all`
              }
            >
              {picking ? (
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <FocusedPicker
                      autoFocus={focusKey === row.key}
                      label="Service"
                      hideLabel
                      variant="embedded"
                      placeholder="Search service or package…"
                      value={row.continuation ? `pkg:${row.continuation.packageGroupId}` : row.serviceCatalogId ? `svc:${row.serviceCatalogId}` : ''}
                      onChange={(v) => pick(row.key, v)}
                      options={serviceOptions}
                      emptyAction={
                        onAddService
                          ? (q, close) => (
                              <button
                                type="button"
                                className="rounded-lg bg-[var(--teal-light)] px-3 py-1.5 text-xs font-semibold text-[var(--teal-strong)] hover:opacity-90"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  close();
                                  onAddService(q, row.key);
                                }}
                              >
                                + Add “{q}”
                              </button>
                            )
                          : askAdminToAdd
                            ? () => <span>Ask your admin to add it</span>
                            : undefined
                      }
                    />
                  </div>
                  {named && changing === row.key && (
                    <button
                      type="button"
                      onClick={() => setChanging(null)}
                      className="shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)] transition-colors"
                    >
                      Cancel
                    </button>
                  )}
                  {rows.length > 1 && (
                    <RemoveButton name={named ? name : 'service'} onClick={() => onChange(rows.filter((r) => r.key !== row.key))} />
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-label={name}
                    className="group min-w-0 flex-1 text-left"
                    title="Click to change service"
                    onClick={() => {
                      setChanging(row.key);
                      setFocusKey(row.key);
                    }}
                  >
                    <span className="inline-flex max-w-full min-w-0 items-baseline gap-1 text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--teal)] transition-colors">
                      <span className="truncate">{name}</span>
                      <span aria-hidden="true" className="text-[11px] font-normal text-[var(--muted)] group-hover:text-[var(--teal)]">
                        ▾
                      </span>
                    </span>
                  </button>
                  <span className="shrink-0 text-right font-num text-sm font-semibold tabular-nums text-[var(--ink)]">
                    {formatAmount(rowPricePaise(row, catalog, place) * rowQuantity(row))}
                  </span>
                  {rows.length > 1 ? (
                    <RemoveButton name={name} onClick={() => onChange(rows.filter((r) => r.key !== row.key))} />
                  ) : (
                    <button
                      type="button"
                      aria-label={`Clear ${name}`}
                      title={`Clear ${name}`}
                      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)] transition-colors tab:h-8 tab:min-h-8 tab:w-8 tab:min-w-8"
                      onClick={() => {
                        update(row.key, {
                          serviceCatalogId: undefined,
                          continuation: undefined,
                          assistingTherapistId: null,
                          sessionShare: null,
                        });
                        setChanging(null);
                      }}
                    >
                      <IconClose className="h-4 w-4" />
                    </button>
                  )}
                </div>
              )}

              {named && row.continuation && (
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
                  <span>
                    Package session {row.continuation.logged + 1} of {row.continuation.packageTotal} · {currencySymbol()}0
                  </span>
                  <button type="button" className={linkBtn} onClick={() => switchToOtherService(row.key)}>
                    Use a different service
                  </button>
                  {packageExpiryState(row.continuation.expiresOn, visitDate) === 'expired' && (
                    <span className="w-full text-[var(--amber-strong)]">This package expired on {formatExpiryDate(row.continuation.expiresOn!)}.</span>
                  )}
                </div>
              )}
              {named && !row.continuation && cat && cat.sessionCount > 1 && (
                <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[var(--muted)]">
                  <span>{cat.sessionCount}-session package</span>
                  <span>·</span>
                  <span className="font-num font-medium text-[var(--ink)]">
                    {perSessionLabel(priceAt(cat, place), cat.sessionCount)}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center rounded-full bg-[var(--teal-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--teal-strong)]">
                    Uses 1 of {cat.sessionCount} today
                  </span>
                </div>
              )}
              {openSame && !newPackageOk.has(row.key) && (
                // The money guard, kept to one quiet line: this row sells a NEW package while the same one still has a session left.
                <p role="alert" className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-[var(--amber-strong)]">
                  <span>
                    {who} still has {sessionsLeft(openSame)} left on this package. This row starts a new one.
                  </span>
                  <button type="button" className={linkBtn} onClick={() => pick(row.key, `pkg:${openSame.packageGroupId}`)}>
                    Use the remaining session
                  </button>
                  <button type="button" className={linkBtn} onClick={() => setNewPackageOk((prev) => new Set(prev).add(row.key))}>
                    Keep the new package
                  </button>
                </p>
              )}

              {named && (showAssistant || (allowQuantity && !isPackageRow(row, catalog))) && (
                <div className="mt-2 flex flex-wrap items-start gap-2">
                  {allowQuantity && !isPackageRow(row, catalog) && (
                    <QuantityChip
                      name={name}
                      value={rowQuantity(row)}
                      onChange={(q) => update(row.key, { quantity: q === 1 ? undefined : q })}
                    />
                  )}
              {showAssistant && (
                <RowShareControl
                  inline
                  row={row}
                  primaryId={primaryId}
                  therapists={therapists}
                  pricePaise={netByKey?.get(row.key) ?? rowPricePaise(row, catalog, place)}
                  isPackage={isPackageRow(row, catalog)}
                  onApply={(nextFields) =>
                    update(row.key, {
                      assistingTherapistId: nextFields.assistingTherapistId,
                      sessionShare: nextFields.sessionShare,
                    })
                  }
                  onPctChange={(pct) =>
                    update(row.key, {
                      sessionShare: row.sessionShare ? { ...row.sessionShare, pct } : null,
                    })
                  }
                  onPctBlur={() => setShareBlurred((prev) => new Set(prev).add(row.key))}
                />
              )}
                </div>
              )}

              {error && <p className="mt-1.5 text-xs text-[var(--rust)]">{error}</p>}
            </div>
          );
        })}
      </div>

      {/* Quick-add chips first, then "+ Other service…" last. While an empty row exists, that empty row is where the next service goes. */}
      {(!rows.some((r) => !hasService(r)) || availableQuickServices.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-1" data-testid="quick-services">
          {availableQuickServices.length > 0 && (
            <>
              <span className="text-xs font-medium text-[var(--muted)]">Quick add:</span>
              {availableQuickServices.map((s) => (
                <button key={s.id} type="button" className={chip} onClick={() => pickQuickService(s)}>
                  + {s.name}
                </button>
              ))}
            </>
          )}
          {!rows.some((r) => !hasService(r)) && (
            <button type="button" className={`${chip} border-dashed text-[var(--teal)]`} onClick={addRow}>
              + Other service…
            </button>
          )}
        </div>
      )}

      {showGuardrail && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]">
          {openPackages.length === 1 ? (
            <>
              <span>
                <span className="font-medium text-[var(--ink)]">Open package:</span> {openPackages[0].serviceName} —{' '}
                {sessionsLeft(openPackages[0])} left ({openPackages[0].logged} of {openPackages[0].packageTotal} used).
              </span>
              <button
                type="button"
                className={linkBtn}
                onClick={() => {
                  const pkgLine = continuationLine(openPackages[0]);
                  // Fill an empty row if there is one; otherwise add the session as its own row.
                  const emptyAt = rows.findIndex((r) => !hasService(r));
                  if (emptyAt >= 0) {
                    onChange(rows.map((r, i) => (i === emptyAt ? { ...pkgLine, key: r.key, assistingTherapistId: r.assistingTherapistId } : r)));
                  } else {
                    onChange([...rows, pkgLine]);
                  }
                }}
              >
                Use a session for this visit ({currencySymbol()}0)
              </button>
            </>
          ) : (
            <div className="w-full space-y-1.5">
              <span>
                <span className="font-medium text-[var(--ink)]">Open packages:</span> {who} has {openPackages.length}. Use one for this visit ({currencySymbol()}0):
              </span>
              <div className="flex flex-wrap gap-1.5" data-testid="package-chips">
                {openPackages.map((pkg) => {
                  const alreadyUsed = rows.some((r) => r.continuation?.packageGroupId === pkg.packageGroupId);
                  if (alreadyUsed) return null;
                  return (
                    <button
                      key={pkg.packageGroupId}
                      type="button"
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--ink)] hover:border-[var(--teal)] hover:bg-[var(--paper)]"
                      onClick={() => {
                        const pkgLine = continuationLine(pkg);
                        const emptyAt = rows.findIndex((r) => !hasService(r));
                        if (emptyAt >= 0) {
                          onChange(rows.map((r, i) => (i === emptyAt ? { ...pkgLine, key: r.key, assistingTherapistId: r.assistingTherapistId } : r)));
                        } else {
                          onChange([...rows, pkgLine]);
                        }
                      }}
                    >
                      <span className="font-medium">{pkg.serviceName}</span>
                      <span className="text-[var(--muted)]">· {sessionsLeft(pkg)} left</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * One unified "+ Share" control on a service row replacing the old "Done by" + "Share" pair.
 * Writes the exact same stored fields via `src/domain/shareChoice.ts`.
 */
function RowShareControl({
  inline = false,
  row,
  primaryId,
  therapists,
  pricePaise,
  isPackage,
  onApply,
  onPctChange,
  onPctBlur,
}: {
  row: DraftLine;
  primaryId: UUID;
  therapists: Therapist[];
  pricePaise: number;
  isPackage: boolean;
  onApply: (next: ShareFields) => void;
  onPctChange: (pct: number) => void;
  onPctBlur: () => void;
  /** Sits on a line with the "times done" chip: no top margin of its own, and the open panel takes the full width. */
  inline?: boolean;
}) {
  const chips = shareChips(row);
  const candidates = useMemo(
    () => shareCandidates(therapists, row, primaryId),
    [therapists, row, primaryId]
  );
  const [open, setOpen] = useState(false);
  const [pickedId, setPickedId] = useState<UUID>('');
  const [editingCustom, setEditingCustom] = useState(false);

  const effectivePickedId =
    candidates.some((c) => c.id === pickedId) ? pickedId : (candidates[0]?.id ?? '');

  if (chips.length === 0 && candidates.length === 0) return null;

  if (chips.length === 0) {
    if (!open) {
      return (
        <div className={inline ? '' : 'mt-2'}>
          <button
            type="button"
            className="inline-flex h-8 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--muted)] transition-colors hover:border-[var(--teal)] hover:text-[var(--teal)]"
            onClick={() => {
              setPickedId(candidates[0]?.id ?? '');
              setOpen(true);
            }}
          >
            + Share
          </button>
        </div>
      );
    }
    return (
      <div
        className={`${inline ? 'w-full' : 'mt-2'} space-y-2 rounded-[10px] border border-[var(--border)] bg-[var(--paper)] p-2.5`}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[var(--muted)]">With</span>
          <PickerMenu
            ariaLabel="Share with"
            caption="With"
            value={effectivePickedId}
            options={candidates.map((t) => ({
              value: t.id,
              label: t.name,
              dotColor: therapistColor(t.id, t.color),
            }))}
            onChange={setPickedId}
            triggerClassName="flex h-8 min-w-[9rem] items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-left text-xs text-[var(--ink)] hover:border-[var(--teal)]"
            renderTrigger={(selected) => (
              <>
                <span className="truncate">{selected?.label ?? 'Choose'}</span>
                <span aria-hidden="true" className="text-[10px] text-[var(--muted)]">
                  ▾
                </span>
              </>
            )}
          />
          <button
            type="button"
            className="ml-auto text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)]"
            onClick={() => setOpen(false)}
          >
            Cancel
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={chip}
            disabled={!effectivePickedId}
            onClick={() => {
              if (!effectivePickedId) return;
              onApply(applyShareChoice(row, { kind: 'did', therapistId: effectivePickedId }, primaryId));
              setOpen(false);
            }}
          >
            Did this service
          </button>
          <span className="ml-1 text-xs text-[var(--muted)]">Helped:</span>
          {SHARE_PCT_CHIPS.map((pct) => (
            <button
              key={pct}
              type="button"
              className={chip}
              disabled={!effectivePickedId}
              onClick={() => {
                if (!effectivePickedId) return;
                onApply(applyShareChoice(row, { kind: 'pct', therapistId: effectivePickedId, pct }, primaryId));
                setOpen(false);
              }}
            >
              {pct}%
            </button>
          ))}
          <button
            type="button"
            className={`${chip} border-dashed`}
            disabled={!effectivePickedId}
            onClick={() => {
              if (!effectivePickedId) return;
              onApply(
                applyShareChoice(row, { kind: 'pct', therapistId: effectivePickedId, pct: NaN }, primaryId)
              );
              setEditingCustom(true);
              setOpen(false);
            }}
          >
            Custom %
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {chips.map((c) => {
        const colleague = therapists.find((t) => t.id === c.therapistId);
        const colleagueName = colleague?.name ?? 'Therapist';
        const ringColor = therapistColor(c.therapistId, colleague?.color);

        if (c.kind === 'did') {
          return (
            <span
              key={`did-${c.therapistId}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--paper)] pl-2 pr-1.5 text-xs text-[var(--ink)]"
            >
              <ShareRing pct={100} color={ringColor} size={18} />
              <span>
                <span className="font-medium">{colleagueName}</span>
                <span className="text-[var(--muted)]"> · did this service</span>
              </span>
              <button
                type="button"
                aria-label={`Remove ${colleagueName} share`}
                className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--rust)]"
                onClick={() => onApply(clearShareKind(row, 'did', primaryId))}
              >
                <IconClose className="h-3.5 w-3.5" />
              </button>
            </span>
          );
        }

        const pendingCustom = Number.isNaN(c.pct) || editingCustom || !isValidSharePct(c.pct);
        const validPct = isValidSharePct(c.pct);
        const preview =
          !isPackage && validPct && pricePaise > 0
            ? formatAmount(roundToRupeeHalfUp((pricePaise * c.pct) / 100))
            : null;

        if (pendingCustom) {
          return (
            <div
              key={`pct-${c.therapistId}`}
              className="inline-flex flex-wrap items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--paper)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
            >
              <ShareRing pct={validPct ? c.pct : 0} color={ringColor} size={18} />
              <span className="font-medium">{colleagueName}</span>
              <div className="relative shrink-0">
                <input
                  type="number"
                  min={1}
                  max={99}
                  inputMode="numeric"
                  aria-label="Percent of this service"
                  className="h-8 w-16 rounded-md border border-[var(--border)] bg-[var(--surface)] py-0 pl-2 pr-6 text-right text-base text-[var(--ink)] [appearance:textfield] sm:text-xs [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  autoFocus
                  onBlur={() => {
                    onPctBlur();
                    if (isValidSharePct(c.pct)) setEditingCustom(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && isValidSharePct(c.pct)) {
                      e.preventDefault();
                      setEditingCustom(false);
                    }
                  }}
                  value={Number.isFinite(c.pct) ? c.pct : ''}
                  onChange={(e) => onPctChange(e.target.value === '' ? NaN : Number(e.target.value))}
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-[var(--muted)]"
                >
                  %
                </span>
              </div>
              {isPackage ? (
                <span className="text-[var(--muted)]">of this session&apos;s package share</span>
              ) : (
                preview && <span className="font-num text-[var(--muted)]">≈ {preview}</span>
              )}
              <button
                type="button"
                aria-label="Remove share"
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--rust)]"
                onClick={() => {
                  setEditingCustom(false);
                  onApply(clearShareKind(row, 'pct', primaryId));
                }}
              >
                <IconClose className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        }

        return (
          <span
            key={`pct-${c.therapistId}`}
            className="inline-flex min-h-8 flex-wrap items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--paper)] pl-2 pr-1.5 py-0.5 text-xs text-[var(--ink)]"
          >
            <ShareRing pct={validPct ? c.pct : 0} color={ringColor} size={18} />
            <span>
              <span className="font-medium">{colleagueName}</span>
              <span className="font-num text-[var(--muted)]"> · {c.pct}%</span>
              {isPackage ? (
                <span className="text-[var(--muted)]"> of this session&apos;s package share</span>
              ) : (
                preview && <span className="font-num text-[var(--muted)]"> · ≈ {preview}</span>
              )}
              {row.sharePrefilled && <span className="text-[var(--muted)]"> · Same as last session</span>}
            </span>
            <button
              type="button"
              aria-label="Remove share"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--rust)]"
              onClick={() => onApply(clearShareKind(row, 'pct', primaryId))}
            >
              <IconClose className="h-3.5 w-3.5" />
            </button>
          </span>
        );
      })}
    </div>
  );
}

/** The one chip on this page — same size and type as the treatment chips (32px, 12px). */
const chip =
  'inline-flex h-8 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--teal)] hover:text-[var(--teal)]';

/**
 * "×1": how many times this service was done in the visit. A small chip (dashed at ×1, teal above it); a tap opens
 * "− ×2 +" in its place, which folds back to the chip when focus leaves it, on Escape, or when − brings it to ×1.
 */
function QuantityChip({ name, value, onChange }: { name: string; value: number; onChange: (q: number) => void }) {
  const [open, setOpen] = useState(false);
  const plusRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) plusRef.current?.focus();
  }, [open]);

  if (!open) {
    const tone =
      value > 1
        ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal)]'
        : 'border-dashed border-[var(--border)] bg-[var(--surface)] font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--teal)]';
    return (
      <button
        type="button"
        className={`inline-flex h-8 min-w-[2.75rem] items-center justify-center rounded-full border px-3 font-num text-xs transition-colors ${tone}`}
        aria-label={`${name}: done ${value === 1 ? 'once' : `${value} times`}. Change how many times`}
        title="Times done"
        data-testid="row-quantity"
        onClick={() => setOpen(true)}
      >
        ×{value}
      </button>
    );
  }
  // 32px to the eye like the chips beside it; the ::after reaches 44px tall for a finger.
  const btn =
    "relative flex h-8 w-8 items-center justify-center rounded-full text-sm text-[var(--teal)] hover:bg-[var(--surface)] disabled:opacity-35 disabled:hover:bg-transparent after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-[''] transition-colors";
  return (
    <span
      className="inline-flex h-8 shrink-0 items-center rounded-full border border-[var(--teal)] bg-[var(--teal-light)]"
      role="group"
      aria-label={`${name}: times done`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className={btn}
        aria-label={`Fewer ${name}`}
        disabled={value <= 1}
        onClick={() => {
          onChange(value - 1);
          if (value - 1 <= 1) setOpen(false);
        }}
      >
        −
      </button>
      <span className="min-w-[1.5rem] text-center font-num text-xs font-semibold tabular-nums text-[var(--teal)]" data-testid="row-quantity">
        ×{value}
      </span>
      <button
        ref={plusRef}
        type="button"
        className={btn}
        aria-label={`More ${name}`}
        disabled={value >= MAX_ROW_QUANTITY}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </span>
  );
}

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Remove ${name}`}
      className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)] tab:h-8 tab:min-h-8 tab:w-8 tab:min-w-8"
      onClick={onClick}
    >
      <IconClose className="h-4 w-4" />
    </button>
  );
}
