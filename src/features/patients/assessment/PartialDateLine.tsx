import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import {
  buildPartialDate,
  daysInMonth,
  parsePartialDate,
  partialDateProblem,
  yearFromYearsAgo,
  yearsAgoFromYear,
} from '@/domain/assessment/partialDate';
import { assessmentSelectCls, noSpinnerCls } from './AssessmentControls';

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * One-line partial history date picker in normal page flow (no border or tinted box):
 * Year (4 digits) linked both ways with "≈ N yrs ago", native Month select, Day box, Clear & Done.
 */
export function PartialDateLine({
  value,
  today,
  onChange,
  onClose,
  ariaLabel,
}: {
  value?: string;
  today: string;
  onChange: (next: string | undefined) => void;
  onClose: () => void;
  ariaLabel: string;
}) {
  const parsed = parsePartialDate(value);
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
  const minDropdownYear = currentYear - 90;
  const dropdownYears = useMemo(
    () => Array.from({ length: 91 }, (_, i) => String(currentYear - i)),
    [currentYear]
  );
  const [yearDraft, setYearDraft] = useState(parsed.year);
  const [customYearMode, setCustomYearMode] = useState(() => {
    if (parsed.year.length !== 4) return false;
    const n = Number(parsed.year);
    return n < minDropdownYear || n > currentYear;
  });
  const [yearsAgoDraft, setYearsAgoDraft] = useState(() => {
    const n = yearsAgoFromYear(parsed.year, today);
    return n !== null && n >= 0 ? String(n) : '';
  });
  const [monthDraft, setMonthDraft] = useState(parsed.month);
  const [dayDraft, setDayDraft] = useState(parsed.day ? String(Number(parsed.day)) : '');

  const yearComplete = yearDraft.length === 4;
  const maxDay =
    yearComplete && monthDraft ? daysInMonth(Number(yearDraft), Number(monthDraft)) : 31;

  const currentParts = {
    year: yearDraft,
    month: yearComplete ? monthDraft : '',
    day: yearComplete && monthDraft ? dayDraft : '',
  };
  const problem = partialDateProblem(currentParts, today);

  function saveIfValid(y: string, m: string, d: string) {
    const parts = { year: y, month: y.length === 4 ? m : '', day: y.length === 4 && m ? d : '' };
    if (!parts.year) {
      onChange(undefined);
      return;
    }
    if (parts.year.length < 4) return;
    if (partialDateProblem(parts, today)) return;
    onChange(buildPartialDate(parts));
  }

  function handleYearChange(raw: string) {
    const y = raw.replace(/\D/g, '').slice(0, 4);
    setYearDraft(y);
    if (y.length === 4) {
      const ago = yearsAgoFromYear(y, today);
      setYearsAgoDraft(ago !== null && ago >= 0 ? String(ago) : '');
      saveIfValid(y, monthDraft, dayDraft);
    } else {
      setYearsAgoDraft('');
      if (y === '') {
        setMonthDraft('');
        setDayDraft('');
        onChange(undefined);
      }
    }
  }

  function handleYearsAgoChange(raw: string) {
    const cleaned = raw.replace(/\D/g, '').slice(0, 3);
    setYearsAgoDraft(cleaned);
    if (cleaned === '') {
      setYearDraft('');
      setMonthDraft('');
      setDayDraft('');
      onChange(undefined);
      return;
    }
    const y = yearFromYearsAgo(cleaned, today);
    if (y) {
      const yNum = Number(y);
      setCustomYearMode(yNum < minDropdownYear || yNum > currentYear);
      setYearDraft(y);
      saveIfValid(y, monthDraft, dayDraft);
    } else {
      const fallbackY = Number(today.slice(0, 4)) - Number(cleaned);
      if (fallbackY >= 1000) {
        setCustomYearMode(fallbackY < minDropdownYear || fallbackY > currentYear);
        setYearDraft(String(fallbackY));
      } else {
        setYearDraft('');
      }
    }
  }

  function handleMonthChange(m: string) {
    const nextDay = m ? dayDraft : '';
    setMonthDraft(m);
    setDayDraft(nextDay);
    saveIfValid(yearDraft, m, nextDay);
  }

  function handleDayChange(raw: string) {
    const cleaned = raw.replace(/\D/g, '').slice(0, 2);
    setDayDraft(cleaned);
    saveIfValid(yearDraft, monthDraft, cleaned);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }

  return (
    <div
      data-testid="partial-date-panel"
      className="mt-1 space-y-1 border-l-2 border-[var(--teal-light)] pl-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="inline-flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]">
            <span>Year</span>
            {customYearMode ? (
              <span className="inline-flex items-center gap-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  aria-label={`${ariaLabel} year`}
                  value={yearDraft}
                  onChange={(e) => handleYearChange(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="YYYY"
                  className="font-num min-h-8 w-[4.5rem] rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-center text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none"
                />
                <Button
                  type="button"
                  onClick={() => {
                    setCustomYearMode(false);
                    const n = Number(yearDraft);
                    if (yearDraft.length !== 4 || n < minDropdownYear || n > currentYear) {
                      handleYearChange('');
                    }
                  }}
                  className="px-1 text-hint font-medium text-[var(--teal-strong)] hover:underline"
                >
                  List
                </Button>
              </span>
            ) : (
              <select
                aria-label={`${ariaLabel} year`}
                value={yearDraft}
                onChange={(e) => {
                  if (e.target.value === 'earlier') {
                    setCustomYearMode(true);
                    handleYearChange('');
                  } else {
                    handleYearChange(e.target.value);
                  }
                }}
                onKeyDown={handleKeyDown}
                className={`${assessmentSelectCls} font-num min-h-8 text-xs tabular-nums`}
              >
                <option value="">Year…</option>
                {dropdownYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
                <option value="earlier">Earlier…</option>
              </select>
            )}
          </label>
          <label className="inline-flex items-center gap-1 text-xs text-[var(--muted)]">
            <span aria-hidden="true">≈</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={3}
              aria-label={`${ariaLabel} years ago`}
              value={yearsAgoDraft}
              onChange={(e) => handleYearsAgoChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="—"
              className="font-num min-h-8 w-12 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-center text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none"
            />
            <span>yrs ago</span>
          </label>
        </div>

        <div className="inline-flex items-center gap-2">
          <select
            aria-label={`${ariaLabel} month`}
            disabled={!yearComplete}
            value={yearComplete ? monthDraft : ''}
            onChange={(e) => handleMonthChange(e.target.value)}
            onKeyDown={handleKeyDown}
            className={`${assessmentSelectCls} min-h-8 text-xs`}
          >
            <option value="">Month</option>
            {MONTHS.map((mon, idx) => {
              const mm = String(idx + 1).padStart(2, '0');
              return (
                <option key={mon} value={mm}>
                  {mon}
                </option>
              );
            })}
          </select>

          <input
            type="number"
            min={1}
            max={maxDay}
            inputMode="numeric"
            aria-label={`${ariaLabel} day`}
            disabled={!yearComplete || !monthDraft}
            value={yearComplete && monthDraft ? dayDraft : ''}
            onChange={(e) => handleDayChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="DD"
            className={`${noSpinnerCls} font-num min-h-8 w-14 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-center text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none disabled:bg-[var(--paper)] disabled:opacity-60`}
          />
        </div>

        <div className="ml-auto inline-flex shrink-0 items-center gap-2">
          <Button
            type="button"
            onClick={() => {
              setCustomYearMode(false);
              setYearDraft('');
              setYearsAgoDraft('');
              setMonthDraft('');
              setDayDraft('');
              onChange(undefined);
              onClose();
            }}
            className="min-h-8 px-1.5 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
          >
            Clear
          </Button>
          <Button
            type="button"
            onClick={onClose}
            className="min-h-8 rounded-md bg-[var(--teal)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--teal-strong)]"
          >
            Done
          </Button>
        </div>
      </div>

      {problem && (
        <p
          role="alert"
          data-testid="partial-date-problem"
          className="text-xs font-medium text-[var(--rust)]"
        >
          {problem}
        </p>
      )}
    </div>
  );
}
