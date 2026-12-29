import type { ReactNode } from 'react';
import { WEEKDAY_META, WEEKDAY_ORDER, formatCompactTime, templatePalettes } from './shiftUtils';
import { daySpans, isClosed, spansText, templateCodes, valueName, type DayValue, type Lunches, type Span, type Week, type WeekContext } from './shiftWeek';

/** The look of a clinic's shift types, worked out once for a screen. */
export interface ShiftLook {
  paletteOf: ReturnType<typeof templatePalettes>;
  codeOf: ReturnType<typeof templateCodes>;
}

export const shiftLook = (templates: WeekContext['templates']): ShiftLook => ({ paletteOf: templatePalettes(templates), codeOf: templateCodes(templates) });

/** Colours of a day: the shift type's own, or a plain look for Custom, clinic hours, off and closed. */
export function dayTone(value: DayValue, day: number, ctx: WeekContext, look: ShiftLook): string {
  if (value.kind === 'shift') {
    const pal = look.paletteOf(value.templateId);
    return `${pal.bg} ${pal.text} ${pal.border}`;
  }
  if (value.kind === 'custom') return 'border-[var(--muted)]/40 bg-[var(--ink)]/[0.07] text-[var(--ink)]';
  if (isClosed(day, ctx.clinic)) return 'border-transparent bg-[var(--ink)]/[0.04] text-[var(--muted)]';
  if (value.kind === 'clinic') return 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]';
  return 'border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]';
}

/** "9–5" that may break after the dash, so it fits a narrow day. */
export function SpanText({ spans }: { spans: readonly Span[] }) {
  if (spans.length === 0) return null;
  return (
    <>
      {formatCompactTime(spans[0][0])}–<wbr />
      {formatCompactTime(spans[spans.length - 1][1])}
    </>
  );
}

/** "Monday: Morning, 9–1 & 2–5" for a screen reader. */
export function dayLabel(value: DayValue, day: number, ctx: WeekContext, lunches?: Lunches): string {
  const spans = daySpans(value, day, ctx, lunches);
  return `${WEEKDAY_META[day].full}: ${valueName(value, day, ctx)}${spans.length > 0 ? `, ${spansText(spans)}` : ''}`;
}

/** The days above a strip. */
export function WeekHeader({ render }: { render?: (day: number) => ReactNode }) {
  return (
    <div className="grid grid-cols-7 gap-1 text-center text-hint text-[var(--muted)]" aria-hidden={render ? undefined : true}>
      {WEEKDAY_ORDER.map((d) => (
        <span key={d}>{render ? render(d) : WEEKDAY_META[d].short}</span>
      ))}
    </div>
  );
}

/** Someone's week as seven small boxes: the shift type's letter and colour, or the times when it has no type. */
export function WeekStrip({ week, ctx, look, lunches, label }: { week: Week; ctx: WeekContext; look: ShiftLook; lunches?: Lunches; label: string }) {
  return (
    <span role="list" aria-label={label} className="grid grid-cols-7 gap-1">
      {WEEKDAY_ORDER.map((d) => {
        const value = week[d];
        const spans = daySpans(value, d, ctx, lunches);
        return (
          <span
            key={d}
            role="listitem"
            aria-label={dayLabel(value, d, ctx, lunches)}
            className={`flex min-h-9 min-w-0 items-center justify-center rounded-lg border px-0.5 text-center leading-tight ${dayTone(value, d, ctx, look)}`}
          >
            {value.kind === 'shift' ? (
              <span className="text-label font-semibold">{look.codeOf(value.templateId)}</span>
            ) : spans.length > 0 ? (
              <span className="text-hint font-medium">
                <SpanText spans={spans} />
              </span>
            ) : (
              <span className="text-hint">{isClosed(d, ctx.clinic) ? 'Shut' : 'Off'}</span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** What the letters stand for: "M Morning 9–1 & 2–5 · E Evening 12:30–9". Only the types in use on the screen. */
export function ShiftKey({ weeks, ctx, look }: { weeks: readonly Week[]; ctx: WeekContext; look: ShiftLook }) {
  const used = ctx.templates.filter((t) => weeks.some((w) => WEEKDAY_ORDER.some((d) => w[d].kind === 'shift' && (w[d] as { templateId: string }).templateId === t.id)));
  if (used.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]" aria-label="Shift types">
      {used.map((t) => {
        const pal = look.paletteOf(t.id);
        return (
          <li key={t.id} className="inline-flex items-center gap-1.5">
            <span className={`inline-flex min-w-5 items-center justify-center rounded border px-1 text-hint font-semibold ${pal.bg} ${pal.text} ${pal.border}`}>{look.codeOf(t.id)}</span>
            {t.name} {spansText(daySpans({ kind: 'shift', templateId: t.id }, 1, ctx))}
          </li>
        );
      })}
    </ul>
  );
}
