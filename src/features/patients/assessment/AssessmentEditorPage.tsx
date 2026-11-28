import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { ErrorNote } from '@/components/ui';
import { SEGMENT_NAMES } from '@/domain/assessment/bodyChartSegments';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { historySentence } from '@/domain/assessment/sentences/history';
import { impressionSentence } from '@/domain/assessment/sentences/impression';
import { interventionSentence } from '@/domain/assessment/sentences/intervention';
import { objectiveSentence } from '@/domain/assessment/sentences/objective';
import { planSentence } from '@/domain/assessment/sentences/plan';
import { safetySentence } from '@/domain/assessment/sentences/safety';
import { secondarySentence } from '@/domain/assessment/sentences/secondary';
import { formatDateDM } from '@/domain/fiscalYear';
import { PatientFollowUpLine } from '@/features/followUp/PatientFollowUpLine';
import { assessmentSelectCls, SectionShell } from './AssessmentControls';
import {
  AssessmentUndoProvider,
  CompleteReminderSheet,
  getCompleteReminders,
  handleNumberEnterNav,
  useUndoRemove,
} from './AssessmentRefinements';
import { AssessmentRightRail } from './AssessmentRightRail';
import { safetyAlerts } from '@/domain/assessment/safetyAlerts';
import { ChiefComplaintSection } from './ChiefComplaintSection';
import { HistorySection } from './HistorySection';
import { ImpressionSection } from './ImpressionSection';
import { InterventionSection } from './InterventionSection';
import { ObjectiveSection } from './ObjectiveSection';
import { PlanSection } from './PlanSection';
import { SafetySection } from './SafetySection';
import { useAssessmentEditor, type AssessmentSectionKey } from './useAssessmentEditor';

const RAIL_STORAGE_KEY = 'theranet.assessment.railOpen';
const PHONE_MAX_WIDTH = 743;
const SHORT_LANDSCAPE_MAX_HEIGHT = 500;

interface StripItem {
  key: AssessmentSectionKey;
  label: string;
  sectionKeys: readonly AssessmentSectionKey[];
}

const SECTION_STRIP: readonly StripItem[] = [
  { key: 'chiefComplaint', label: 'Chief complaint', sectionKeys: ['chiefComplaint'] },
  { key: 'history', label: 'History', sectionKeys: ['history'] },
  { key: 'safety', label: 'Safety', sectionKeys: ['safety'] },
  { key: 'objective', label: 'Objective', sectionKeys: ['objective'] },
  { key: 'impression', label: 'Impression', sectionKeys: ['impression'] },
  { key: 'intervention', label: 'Treatment & plan', sectionKeys: ['intervention', 'plan'] },
];

const ALL_SECTION_KEYS: readonly AssessmentSectionKey[] = [
  'chiefComplaint',
  'history',
  'safety',
  'objective',
  'impression',
  'intervention',
  'plan',
];

function readViewportFlags(): { isPhone: boolean; isShortLandscape: boolean } {
  if (typeof window === 'undefined') return { isPhone: false, isShortLandscape: false };
  const w = window.innerWidth;
  const h = window.innerHeight;
  let isPhone = w > 0 && w <= PHONE_MAX_WIDTH;
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia(`(max-width: ${PHONE_MAX_WIDTH}px)`);
    if (mq && typeof mq.matches === 'boolean') {
      isPhone = mq.matches || isPhone;
    }
  }
  const isShortLandscape = h > 0 && h <= SHORT_LANDSCAPE_MAX_HEIGHT;
  return { isPhone, isShortLandscape };
}

function useViewportFlags(): { isPhone: boolean; isShortLandscape: boolean } {
  const [flags, setFlags] = useState(readViewportFlags);

  useEffect(() => {
    const update = () => setFlags(readViewportFlags());
    update();
    window.addEventListener('resize', update);
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia(`(max-width: ${PHONE_MAX_WIDTH}px)`)
        : null;
    mq?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);

  return flags;
}

function readInitialRailOpen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(RAIL_STORAGE_KEY);
    if (saved === '0') return false;
    if (saved === '1') return true;
  } catch {
    // ignore storage errors
  }
  return window.innerWidth >= 1200 && (window.innerHeight === 0 || window.innerHeight > 500);
}

function formatBodyChartMarkLabel(segment: string, symptom: string): string {
  const [code, side] = segment.split('|');
  const base = SEGMENT_NAMES[code] ?? code;
  const place = side === 'Left' || side === 'Right' ? `${side} ${base}` : base;
  return `${place} ${symptom.toLowerCase()} mark`;
}

/**
 * Assessment editor (v1.4) — built side by side with legacy `NoteEditorPage.tsx`.
 * Gated to pilot clinics via `NoteEditorDispatch.tsx`.
 */
export function AssessmentEditorPage() {
  return (
    <AssessmentUndoProvider>
      <AssessmentEditorInner />
    </AssessmentUndoProvider>
  );
}

function AssessmentEditorInner() {
  const navigate = useNavigate();
  const notifyRemove = useUndoRemove();
  const { isPhone, isShortLandscape } = useViewportFlags();
  const { patientId, noteId } = useParams({ strict: false }) as {
    patientId: string;
    noteId?: string;
  };
  const { visitId, appointmentId, from: backTo } = useSearch({ strict: false }) as {
    visitId?: string;
    appointmentId?: string;
    from?: PatientProfileBackTarget;
  };

  const handleNoteIdResolved = useCallback(
    (resolvedId: string) => {
      if (noteId === resolvedId) return;
      void navigate({
        to: '/patients/$patientId/notes/$noteId',
        params: { patientId, noteId: resolvedId },
        replace: true,
        search: {
          ...(visitId ? { visitId } : {}),
          ...(appointmentId ? { appointmentId } : {}),
          ...(backTo ? { from: backTo } : {}),
        },
      });
    },
    [navigate, patientId, noteId, visitId, appointmentId, backTo],
  );

  const handleSaved = useCallback(() => {
    void navigate({
      to: '/patients/$patientId',
      params: { patientId },
      search: backTo ? { from: backTo } : undefined,
    });
  }, [navigate, patientId, backTo]);

  const editor = useAssessmentEditor({
    patientId,
    noteId,
    visitId: visitId ?? null,
    appointmentId: appointmentId ?? null,
    onNoteIdResolved: handleNoteIdResolved,
    onSaved: handleSaved,
  });

  const [railOpen, setRailOpen] = useState<boolean>(readInitialRailOpen);
  const [phoneMenuOpen, setPhoneMenuOpen] = useState(false);
  const [completeSheetOpen, setCompleteSheetOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<AssessmentSectionKey>('chiefComplaint');
  const [stripHasLeftOverflow, setStripHasLeftOverflow] = useState(false);
  const [stripHasRightOverflow, setStripHasRightOverflow] = useState(false);
  const skipSpyUntilRef = useRef<number>(0);
  const stripNavRef = useRef<HTMLElement | null>(null);
  // The open section's header pins under this bar; its live height feeds --assess-bar-h (phone, iPad and
  // short-landscape bars differ in height).
  const [barEl, setBarEl] = useState<HTMLElement | null>(null);
  const [barHeight, setBarHeight] = useState<number | null>(null);
  useEffect(() => {
    if (!barEl) return;
    const measure = () => setBarHeight(barEl.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(barEl);
    return () => ro.disconnect();
  }, [barEl]);
  const pillRefs = useRef<Map<AssessmentSectionKey, HTMLSpanElement>>(new Map());
  const initializedOpenRef = useRef(false);
  const pendingScrollKeyRef = useRef<AssessmentSectionKey | null>(null);

  // Open section(s): defaults to single-section accordion; Expand all / Collapse all lets clinicians open or fold every section at once.
  const [openSections, setOpenSections] = useState<ReadonlySet<AssessmentSectionKey>>(
    () => new Set<AssessmentSectionKey>(['chiefComplaint']),
  );

  // The v1.4 editor widens the desktop canvas (`wideMain`) and hides Shell's phone bottom nav
  // (`editorFocus`, replaced by this page's own bottom action bar). Both flags are scoped strictly
  // to this page and cleaned up on unmount.
  useEffect(() => {
    document.documentElement.dataset.wideMain = '1';
    document.documentElement.dataset.editorFocus = '1';
    return () => {
      delete document.documentElement.dataset.wideMain;
      delete document.documentElement.dataset.editorFocus;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(RAIL_STORAGE_KEY, railOpen ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [railOpen]);

  // Close the phone ⋯ menu on Escape or when crossing above 744px.
  useEffect(() => {
    if (!isPhone && phoneMenuOpen) setPhoneMenuOpen(false);
    if (!phoneMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPhoneMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPhone, phoneMenuOpen]);

  // Print text for every section — folded sections display the exact print sentence once.
  const summaries = useMemo(
    () => ({
      chiefComplaint: chiefComplaintSentence(editor.payload, 'print'),
      secondary: secondarySentence(editor.payload, 'print'),
      history: historySentence(editor.payload, 'print'),
      safety: safetySentence(editor.payload, 'print'),
      objective: objectiveSentence(editor.payload, 'print'),
      impression: impressionSentence(editor.payload, 'print'),
      intervention: interventionSentence(editor.payload, 'print'),
      plan: planSentence(editor.payload, 'print'),
    }),
    [editor.payload],
  );

  // On initial load: a brand-new empty assessment opens Chief complaint; an existing note
  // that already holds recorded data opens with every section folded to its print sentence.
  useEffect(() => {
    if (!editor.ready || !editor.patient || initializedOpenRef.current) return;
    initializedOpenRef.current = true;
    const hasAnyData =
      Boolean(summaries.secondary) || ALL_SECTION_KEYS.some((k) => Boolean(summaries[k]));
    setOpenSections(hasAnyData ? new Set() : new Set<AssessmentSectionKey>(['chiefComplaint']));
  }, [editor.ready, editor.patient, summaries]);

  // Scroll-spy: highlight the pill for whichever section is currently in view.
  useEffect(() => {
    if (!editor.ready || !editor.patient || typeof IntersectionObserver === 'undefined') return;
    const visible = new Set<AssessmentSectionKey>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = entry.target.id.replace(/^sec-/, '') as AssessmentSectionKey;
          if (!ALL_SECTION_KEYS.includes(key)) continue;
          if (entry.isIntersecting) visible.add(key);
          else visible.delete(key);
        }
        if (Date.now() < skipSpyUntilRef.current) return;
        const firstVisible = ALL_SECTION_KEYS.find((k) => visible.has(k));
        if (firstVisible) setActiveSection(firstVisible);
      },
      { rootMargin: '-120px 0px -55% 0px', threshold: 0 },
    );

    for (const key of ALL_SECTION_KEYS) {
      const el = document.getElementById(`sec-${key}`);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [editor.ready, editor.patient]);

  // Edge fades on the section strip whenever pills sit off-screen to the left or right.
  const updateStripFade = useCallback(() => {
    const el = stripNavRef.current;
    if (!el) return;
    setStripHasLeftOverflow(el.scrollLeft > 2);
    setStripHasRightOverflow(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateStripFade();
    window.addEventListener('resize', updateStripFade);
    return () => window.removeEventListener('resize', updateStripFade);
  }, [updateStripFade, isPhone, isShortLandscape, editor.ready]);

  // Keep the active section pill scrolled into view on narrow screens.
  useEffect(() => {
    if (!isPhone) return;
    const activeStripKey =
      SECTION_STRIP.find((item) => item.sectionKeys.includes(activeSection))?.key ?? activeSection;
    const pillWrap = pillRefs.current.get(activeStripKey);
    pillWrap?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [activeSection, isPhone]);

  // Header alerts omit Impression Precaution (usually multi-sentence patient dos/don'ts; kept in Impression,
  // Intervention risk strip, rail, and print) so true medical contraindications stay front and centre (H1).
  const alerts = useMemo(() => {
    const all = safetyAlerts(editor.payload, { includePrecaution: false });
    return [...all.filter((a) => a.tone === 'concern'), ...all.filter((a) => a.tone !== 'concern')];
  }, [editor.payload]);

  const safetyHeaderState = useMemo<'concern' | 'clear' | undefined>(() => {
    const rf = editor.payload.screening.redFlags;
    if (rf && Object.values(rf).includes('Yes')) return 'concern';
    if (
      editor.payload.statements?.noRedFlagsReviewed ||
      editor.payload.screening.redFlagBulkNegative
    ) {
      return 'clear';
    }
    return undefined;
  }, [editor.payload.screening, editor.payload.statements]);

  const touchedCount = useMemo(
    () =>
      ALL_SECTION_KEYS.filter((k) =>
        k === 'chiefComplaint'
          ? Boolean(summaries.chiefComplaint || summaries.secondary)
          : Boolean(summaries[k]),
      ).length,
    [summaries],
  );

  const completeReminders = useMemo(
    () => getCompleteReminders(editor.payload, summaries),
    [editor.payload, summaries],
  );
  const hasRedFlagYes = completeReminders.some((item) => item.tone === 'concern');

  function handleRequestComplete() {
    const hasRegion = Boolean(editor.payload.chiefComplaint.anatomicalRegion);
    const hasSystemic = Boolean(editor.payload.chiefComplaint.systemicSymptoms?.length);
    if (!hasRegion && !hasSystemic) {
      void editor.save('completed');
      return;
    }
    if (completeReminders.length === 0) {
      void editor.save('completed');
      return;
    }
    setCompleteSheetOpen(true);
  }

  function handleCompleteAnyway() {
    setCompleteSheetOpen(false);
    if (hasRedFlagYes) {
      void editor.save('completed', { skipRedFlagConfirm: true });
    } else {
      void editor.save('completed');
    }
  }

  const allExpanded = openSections.size === ALL_SECTION_KEYS.length;
  const anyExpanded = openSections.size > 0;

  const scrollSectionIntoView = useCallback((key: AssessmentSectionKey) => {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const el = document.getElementById(`sec-${key}`);
    if (typeof el?.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  }, []);

  // Scroll after React commits folding a tall section so the target section lands cleanly under the sticky strip.
  useEffect(() => {
    const target = pendingScrollKeyRef.current;
    if (!target) return;
    pendingScrollKeyRef.current = null;
    scrollSectionIntoView(target);
  }, [openSections, scrollSectionIntoView]);

  // Header only opens or folds its own section — never opens another section.
  // In single-open mode, opening a folded section folds whichever single section was open.
  function toggleSection(key: AssessmentSectionKey) {
    if (openSections.size > 1) {
      setOpenSections((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      if (!openSections.has(key)) setActiveSection(key);
      return;
    }
    if (openSections.has(key)) {
      setOpenSections(new Set());
    } else {
      skipSpyUntilRef.current = Date.now() + 600;
      pendingScrollKeyRef.current = key;
      setOpenSections(new Set([key]));
      setActiveSection(key);
    }
  }

  // Bottom-right "Next: <next> →" button: in single-open mode folds current, opens next, and scrolls after commit.
  // After Expand all (several open), folds nothing and simply scrolls to the next section.
  function goToNextSection(nextKey: AssessmentSectionKey) {
    skipSpyUntilRef.current = Date.now() + 600;
    setActiveSection(nextKey);
    if (openSections.size > 1) {
      // Several open (after Expand all): fold nothing; open the next one too if it was folded by hand.
      if (openSections.has(nextKey)) {
        scrollSectionIntoView(nextKey);
      } else {
        pendingScrollKeyRef.current = nextKey;
        setOpenSections((prev) => new Set([...prev, nextKey]));
      }
      return;
    }
    pendingScrollKeyRef.current = nextKey;
    setOpenSections(new Set([nextKey]));
  }

  function expandAllSections() {
    setOpenSections(new Set(ALL_SECTION_KEYS));
  }

  function collapseAllSections() {
    setOpenSections(new Set());
  }

  function jumpTo(key: AssessmentSectionKey) {
    skipSpyUntilRef.current = Date.now() + 600;
    setActiveSection(key);
    const next = openSections.size > 1 ? new Set([...openSections, key]) : new Set([key]);
    const changed = next.size !== openSections.size || [...next].some((k) => !openSections.has(k));
    if (changed) {
      // Opening the target folds the section you were in; scroll only after that fold has rendered, or the page
      // shrinks under the scroll and the target's top lands hidden under the pinned bars (owner, 2026-11-27).
      pendingScrollKeyRef.current = key;
      setOpenSections(next);
    } else {
      scrollSectionIntoView(key);
    }
  }

  if (!editor.canViewClinicalNotes) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <ErrorNote message="You do not have permission to view clinical assessments." />
      </div>
    );
  }

  if (!editor.ready || !editor.patient) {
    return (
      <div className="mx-auto max-w-5xl p-6 text-sm text-[var(--muted)]">
        Loading assessment…
      </div>
    );
  }

  const lenses = editor.payload.lenses ?? { msk: true, neuro: false, cardio: false, internal: false };
  const saveLabel =
    editor.saveIndicator === 'saving'
      ? 'Saving…'
      : editor.saveIndicator === 'unsaved'
        ? 'Unsaved'
        : 'Saved';

  // Section strip element: kept sticky under the header on normal viewports, allowed to scroll
  // away on short landscape screens (<= 500px tall) so >= 60% viewport height stays free for the form.
  const sectionStripEl = (
    <div
      className={`relative flex items-center border-t border-[var(--border)]/70 ${isShortLandscape ? '-mx-4 border-b bg-[var(--surface)] px-4' : ''
        }`}
    >
      {isPhone && (
        <span
          data-testid="phone-strip-progress"
          aria-label={`${touchedCount} of 7 sections recorded`}
          className="font-num mr-1.5 shrink-0 rounded-full bg-[var(--paper)] px-2 py-1 text-xs font-semibold tabular-nums text-[var(--muted)]"
        >
          {touchedCount}/7
        </span>
      )}
      <div className="relative min-w-0 flex-1">
        <nav
          ref={stripNavRef}
          onScroll={updateStripFade}
          aria-label="Assessment sections"
          data-testid="section-strip"
          className={`flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${isPhone ? 'py-0.5 pr-6' : 'py-1.5'}`}
        >
          {SECTION_STRIP.map((item) => {
            const hasContent = item.sectionKeys.some((k) =>
              k === 'chiefComplaint'
                ? Boolean(summaries.chiefComplaint || summaries.secondary)
                : Boolean(summaries[k]),
            );
            const state: 'filled' | 'empty' = hasContent ? 'filled' : 'empty';
            const isActive = item.sectionKeys.includes(activeSection);

            return (
              <span
                key={item.key}
                ref={(el) => {
                  if (el) pillRefs.current.set(item.key, el);
                  else pillRefs.current.delete(item.key);
                }}
                className="shrink-0"
              >
                <Button
                  type="button"
                  data-state={state}
                  aria-current={isActive ? 'location' : undefined}
                  onClick={() => jumpTo(item.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border text-xs font-medium transition-colors ${isPhone ? 'min-h-9 px-2.5 py-1.5' : 'px-3 py-1'} ${isActive
                    ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                    }`}
                >
                  <span
                    aria-hidden="true"
                    // On the active (dark teal) pill the dot is white so it stays visible.
                    className={`h-2 w-2 shrink-0 rounded-full ${isActive ? (hasContent ? 'bg-white' : 'bg-white/45') : hasContent ? 'bg-[var(--teal)]' : 'bg-[var(--border)]'
                      }`}
                  />
                  <span>{item.label}</span>
                </Button>
              </span>
            );
          })}
        </nav>

        {/* Left-edge fade when pills have scrolled off to the left */}
        {isPhone && stripHasLeftOverflow && (
          <div
            aria-hidden="true"
            data-testid="strip-left-fade"
            className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-[var(--surface)] to-transparent"
          />
        )}

        {/* Right-edge fade while more pills sit off-screen */}
        {isPhone && stripHasRightOverflow && (
          <div
            aria-hidden="true"
            data-testid="strip-right-fade"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--surface)] to-transparent"
          />
        )}
      </div>
      {!isPhone && (
        <span
          data-testid="strip-position"
          className="font-num ml-2 shrink-0 text-xs tabular-nums text-[var(--muted)]"
        >
          {touchedCount}/{ALL_SECTION_KEYS.length} recorded
        </span>
      )}
    </div>
  );

  return (
    <div
      className={isPhone ? 'pb-[calc(5.25rem+env(safe-area-inset-bottom))]' : 'pb-16'}
      style={barHeight ? ({ '--assess-bar-h': `${barHeight}px` } as CSSProperties) : undefined}
    >
      {/* Sticky assessment sub-bar (opaque surface so scrolled text never bleeds behind buttons) */}
      <header
        ref={setBarEl}
        className={`sticky top-[var(--app-header-h,3.5rem)] z-20 -mx-4 border-b border-[var(--border)] bg-[var(--surface)] px-4 ${isShortLandscape ? 'py-1' : 'pt-1 tab:pt-2'
          }`}
      >
        {isPhone ? (
          /* Phone (< 744 px): one compact 44px row: ← | truncated name + Assessment | ⋯ menu */
          <div className="flex items-center gap-2 pb-1">
            <Link
              to="/patients/$patientId"
              params={{ patientId }}
              search={backTo ? { from: backTo } : undefined}
              aria-label={`Back to ${editor.patient.name}`}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-base font-medium text-[var(--ink)] hover:border-[var(--teal)]"
            >
              ←
            </Link>

            <div className="min-w-0 flex-1">
              <div className="font-display truncate text-sm font-semibold leading-tight text-[var(--ink)]">
                {editor.patient.name}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] leading-tight text-[var(--muted)]">
                <span>Assessment</span>
                {editor.status === 'completed' && (
                  <span className="rounded-full bg-[var(--moss-light)] px-1.5 py-0.25 text-[10px] font-semibold text-[var(--moss-strong)]">
                    Completed
                  </span>
                )}
              </div>
            </div>

            <Button
              type="button"
              data-testid="phone-header-menu-btn"
              aria-label="More options"
              aria-haspopup="menu"
              aria-expanded={phoneMenuOpen}
              onClick={() => setPhoneMenuOpen((v) => !v)}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-lg font-bold text-[var(--ink)] hover:border-[var(--teal)]"
            >
              ⋯
            </Button>
          </div>
        ) : (
          /* Tablet & desktop (>= 744 px): strictly single-row header (H2) */
          <div
            data-testid="desktop-header-row"
            className={`flex flex-nowrap items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${isShortLandscape ? 'py-0.5' : 'pb-1.5'
              }`}
          >
            <Link
              to="/patients/$patientId"
              params={{ patientId }}
              search={backTo ? { from: backTo } : undefined}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)] hover:border-[var(--teal)]"
            >
              <span aria-hidden="true" className="text-[var(--muted)]">←</span>
              <span className="max-w-[140px] truncate">{editor.patient.name}</span>
            </Link>

            <div className="flex min-w-0 shrink-0 items-center gap-1.5">
              <h1 className="font-display text-sm font-semibold text-[var(--ink)]">Assessment</h1>
              {editor.patient.mrno && !isShortLandscape && (
                <span className="font-num rounded bg-[var(--paper)] px-1.5 py-0.5 text-xs text-[var(--muted)] tabular-nums">
                  {editor.patient.mrno}
                </span>
              )}
              {editor.visitDate && !isShortLandscape && (
                <span className="font-num hidden text-xs text-[var(--muted)] tabular-nums desktop:inline">
                  · {formatDateDM(editor.visitDate)}
                </span>
              )}
              {editor.status === 'completed' && (
                <span className="rounded-full bg-[var(--moss-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--moss-strong)]">
                  Completed
                </span>
              )}
            </div>

            <div className="hidden shrink-0 text-xs xl:block">
              <PatientFollowUpLine
                patient={editor.patient}
                label="Patient follow-up"
                emptyText="not set"
              />
            </div>

            {/* Quiet read-only medical safety pill (no Precaution — H1); capped width with full text on title */}
            {alerts.length > 0 && (
              <span
                data-testid="header-safety-alert"
                title={alerts.map((a) => `${a.label}: ${a.text}`).join(' · ')}
                className={`inline-flex max-w-[240px] shrink-0 items-center gap-1 truncate rounded-full border px-2.5 py-0.5 text-xs font-semibold ${alerts[0].tone === 'concern'
                    ? 'border-[var(--rust)]/40 bg-[var(--rust-light)] text-[var(--rust)]'
                    : 'border-[var(--amber)]/35 bg-[var(--amber-light)] text-[var(--amber-strong)]'
                  }`}
              >
                <span className="truncate">
                  {alerts[0].label}: {alerts[0].text}
                </span>
                {alerts.length > 1 && <span className="shrink-0">+{alerts.length - 1}</span>}
              </span>
            )}

            <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-1.5 desktop:gap-2">
              <select
                aria-label="Attending therapist"
                disabled={editor.readOnly}
                value={editor.therapistId}
                onChange={(e) => editor.setTherapistId(e.target.value)}
                className={`${assessmentSelectCls} max-w-[136px] desktop:max-w-[164px] text-xs`}
              >
                {(editor.therapists ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>

              {!editor.readOnly && (
                <span
                  className="inline-block min-w-[46px] text-right text-xs text-[var(--muted)]"
                  role="status"
                >
                  {saveLabel}
                </span>
              )}

              {!editor.readOnly && (editor.saveIndicator === 'unsaved' || Boolean(editor.error)) && (
                <Button
                  type="button"
                  disabled={editor.busy}
                  onClick={() => void editor.save('draft')}
                  className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-mist)] disabled:opacity-50"
                >
                  Save now
                </Button>
              )}

              <span aria-hidden="true" className="hidden h-5 w-px bg-[var(--border)] desktop:block" />

              <Button
                type="button"
                onClick={() => setRailOpen((v) => !v)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${railOpen
                  ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                  }`}
              >
                Body chart
              </Button>

              {editor.persistedNoteId && editor.canPrintNotes && (
                <Link
                  to="/patients/$patientId/notes/$noteId/print"
                  params={{ patientId, noteId: editor.persistedNoteId }}
                  search={backTo ? { from: backTo } : undefined}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]"
                >
                  Print
                </Link>
              )}

              {!editor.readOnly && (
                <Button
                  type="button"
                  disabled={editor.busy}
                  onClick={handleRequestComplete}
                  className="rounded-lg bg-[var(--teal)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--teal-strong)] disabled:opacity-50"
                >
                  Complete
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Section strip stays inside sticky header on normal heights */}
        {!isShortLandscape && sectionStripEl}
      </header>

      {/* Short landscape (<= 500px tall): strip scrolls away so >= 60% of height stays for the form */}
      {isShortLandscape && sectionStripEl}

      {/* Phone ⋯ menu: Patient ID header + Therapist, Body chart, Print, Save draft */}
      {isPhone && phoneMenuOpen && (
        <div
          className="fixed inset-0 z-40"
          role="dialog"
          aria-modal="true"
          aria-label="Assessment actions"
          data-testid="phone-header-menu"
        >
          <div className="absolute inset-0 bg-black/30" onClick={() => setPhoneMenuOpen(false)} />
          <div
            role="menu"
            className="absolute right-3 top-[calc(var(--app-header-h,3.5rem)+3.25rem)] w-[min(19rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl"
          >
            {/* Menu header with Patient ID */}
            <div className="border-b border-[var(--border)] bg-[var(--paper)] px-4 py-3">
              <div className="font-display text-sm font-semibold text-[var(--ink)]">
                {editor.patient.name}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--muted)]">
                {editor.patient.mrno && (
                  <span className="font-num tabular-nums">
                    Patient ID: {editor.patient.mrno}
                  </span>
                )}
                {editor.visitDate && (
                  <span className="font-num tabular-nums">· {formatDateDM(editor.visitDate)}</span>
                )}
              </div>
              <div className="mt-1 text-xs">
                <PatientFollowUpLine
                  patient={editor.patient}
                  label="Patient follow-up"
                  emptyText="not set"
                />
              </div>
              {alerts.length > 0 && (
                <div className="mt-2 rounded-lg border border-[var(--amber)]/35 bg-[var(--amber-light)] px-2.5 py-1 text-xs font-semibold text-[var(--amber-strong)]">
                  {alerts.map((a) => `${a.label}: ${a.text}`).join(' · ')}
                </div>
              )}
            </div>

            {/* Menu items: Therapist, Body chart, Print, Save draft (each >= 44px tall) */}
            <div className="divide-y divide-[var(--border)]/70 p-2">
              <div className="px-2 py-2">
                <label
                  htmlFor="phone-therapist-select"
                  className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]"
                >
                  Therapist
                </label>
                <select
                  id="phone-therapist-select"
                  aria-label="Attending therapist"
                  disabled={editor.readOnly}
                  value={editor.therapistId}
                  onChange={(e) => editor.setTherapistId(e.target.value)}
                  className={`${assessmentSelectCls} min-h-11 w-full text-sm`}
                >
                  {(editor.therapists ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <Button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPhoneMenuOpen(false);
                  if (allExpanded) collapseAllSections();
                  else expandAllSections();
                }}
                className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
              >
                <span>{allExpanded ? 'Collapse all sections' : 'Expand all sections'}</span>
              </Button>

              <Button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPhoneMenuOpen(false);
                  setRailOpen((v) => !v);
                }}
                className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
              >
                <span>Body chart</span>
                <span className="text-xs text-[var(--muted)]">{railOpen ? 'Shown' : 'Open'}</span>
              </Button>

              {editor.persistedNoteId && editor.canPrintNotes ? (
                <Link
                  to="/patients/$patientId/notes/$noteId/print"
                  params={{ patientId, noteId: editor.persistedNoteId }}
                  search={backTo ? { from: backTo } : undefined}
                  role="menuitem"
                  onClick={() => setPhoneMenuOpen(false)}
                  className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
                >
                  Print
                </Link>
              ) : (
                <Button
                  type="button"
                  role="menuitem"
                  disabled
                  className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--muted)] opacity-50"
                >
                  Print
                </Button>
              )}

              <Button
                type="button"
                role="menuitem"
                disabled={editor.busy || editor.readOnly}
                onClick={() => {
                  setPhoneMenuOpen(false);
                  void editor.save('draft');
                }}
                className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)] disabled:opacity-50"
              >
                Save draft
              </Button>
            </div>
          </div>
        </div>
      )}

      {!isPhone && (
        <div className="pt-2 desktop:hidden">
          <PatientFollowUpLine
            patient={editor.patient}
            label="Patient follow-up"
            emptyText="not set"
          />
        </div>
      )}
      {editor.error && (
        <div className="mt-3">
          <ErrorNote message={editor.error} />
        </div>
      )}

      {/* 2-zone shell: Center continuous sheet · Right collapsible rail */}
      <div className="flex items-start gap-3.5 pt-4 xl:gap-5">
        {/* Center canvas */}
        <main
          data-number-nav-root="1"
          onKeyDown={handleNumberEnterNav}
          className="min-w-0 flex-1"
        >
          {/* Focus bar + Progress strip (progress sits inside strip on phone) */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                Focus
              </span>
              {(
                [
                  ['msk', 'Musculoskeletal'],
                  ['neuro', 'Neuro'],
                  ['cardio', 'Cardio'],
                  ['internal', 'Internal'],
                ] as const
              ).map(([key, label]) => {
                const active = Boolean(lenses[key]);
                return (
                  <Button
                    key={key}
                    type="button"
                    disabled={editor.readOnly}
                    aria-pressed={active}
                    onClick={() =>
                      editor.updatePayload((prev) => ({
                        ...prev,
                        lenses: {
                          msk: prev.lenses?.msk ?? true,
                          neuro: prev.lenses?.neuro ?? false,
                          cardio: prev.lenses?.cardio ?? false,
                          internal: prev.lenses?.internal ?? false,
                          [key]: !active,
                        },
                      }))
                    }
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${active
                      ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)]'
                      }`}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>

            {!isPhone && (
              <div className="flex items-center gap-3 text-xs text-[var(--muted)]">
                <span className="font-num tabular-nums">
                  {touchedCount} of 7 sections recorded
                </span>
                <span className="inline-flex items-center gap-1.5">
                  {!allExpanded && (
                    <Button
                      type="button"
                      onClick={expandAllSections}
                      className="rounded px-1.5 py-0.5 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--teal-strong)]"
                    >
                      Expand all
                    </Button>
                  )}
                  {!allExpanded && anyExpanded && (
                    <span aria-hidden="true" className="text-[var(--border)]">
                      ·
                    </span>
                  )}
                  {anyExpanded && (
                    <Button
                      type="button"
                      onClick={collapseAllSections}
                      className="rounded px-1.5 py-0.5 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--teal-strong)]"
                    >
                      Collapse all
                    </Button>
                  )}
                </span>
              </div>
            )}
          </div>

          {/* One card per section (owner, 2026-11-27) — accordion by default, or all expanded/collapsed.
              No overflow clipping here: it would stop the open section's header from pinning. */}
          <div className="flex flex-col gap-3">
            {/* 1. Chief complaint */}
            <SectionShell
              id="sec-chiefComplaint"
              number={1}
              title="Chief complaint"
              folded={!openSections.has('chiefComplaint')}
              summary={summaries.chiefComplaint}
              secondarySummary={summaries.secondary}
              emptyText="Tap to record the presenting problem and region"
              onToggleFold={() => toggleSection('chiefComplaint')}
              nextLabel={!editor.readOnly ? 'History' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('history') : undefined}
            >
              <ChiefComplaintSection
                payload={editor.payload}
                previous={editor.previous ?? null}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>

            {/* 2. History */}
            <SectionShell
              id="sec-history"
              number={2}
              title="History"
              folded={!openSections.has('history')}
              summary={summaries.history}
              emptyText="Tap to add history — or mark No relevant history"
              onToggleFold={() => toggleSection('history')}
              nextLabel={!editor.readOnly ? 'Safety' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('safety') : undefined}
            >
              <HistorySection
                payload={editor.payload}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>

            {/* 3. Safety */}
            <SectionShell
              id="sec-safety"
              number={3}
              title="Safety"
              folded={!openSections.has('safety')}
              summary={summaries.safety}
              emptyText="Tap to screen red flags and precautions"
              headerState={safetyHeaderState}
              onToggleFold={() => toggleSection('safety')}
              nextLabel={!editor.readOnly ? 'Objective' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('objective') : undefined}
            >
              <SafetySection
                payload={editor.payload}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
                patientSex={editor.patient.sex}
              />
            </SectionShell>

            {/* 4. Objective */}
            <SectionShell
              id="sec-objective"
              number={4}
              title="Objective"
              folded={!openSections.has('objective')}
              summary={summaries.objective}
              emptyText="Tap to record examination findings"
              onToggleFold={() => toggleSection('objective')}
              nextLabel={!editor.readOnly ? 'Clinical impression' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('impression') : undefined}
            >
              <ObjectiveSection
                payload={editor.payload}
                previous={editor.previous ?? null}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>

            {/* 5. Clinical impression */}
            <SectionShell
              id="sec-impression"
              number={5}
              title="Clinical impression"
              folded={!openSections.has('impression')}
              summary={summaries.impression}
              emptyText="Tap to record working impression and precautions"
              onToggleFold={() => toggleSection('impression')}
              nextLabel={!editor.readOnly ? 'Intervention' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('intervention') : undefined}
            >
              <ImpressionSection
                payload={editor.payload}
                previous={editor.previous ?? null}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
                onJump={jumpTo}
              />
            </SectionShell>

            {/* 6. Intervention */}
            <SectionShell
              id="sec-intervention"
              number={6}
              title="Intervention"
              folded={!openSections.has('intervention')}
              summary={summaries.intervention}
              emptyText="Tap to record treatment and dosage"
              onToggleFold={() => toggleSection('intervention')}
              nextLabel={!editor.readOnly ? 'Plan & goals' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('plan') : undefined}
            >
              <InterventionSection
                payload={editor.payload}
                previous={editor.previous ?? null}
                usual={editor.usual ?? null}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>

            {/* 7. Plan & goals */}
            <SectionShell
              id="sec-plan"
              number={7}
              title="Plan & goals"
              folded={!openSections.has('plan')}
              summary={summaries.plan}
              emptyText="Tap to set goals and follow-up plan"
              onToggleFold={() => toggleSection('plan')}
            >
              <PlanSection
                payload={editor.payload}
                previous={editor.previous ?? null}
                patientId={patientId}
                visitDate={editor.visitDate ?? null}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>
          </div>
        </main>

        {/* Right collapsible rail / drawer / sheet */}
        <AssessmentRightRail
          open={railOpen}
          onClose={() => setRailOpen(false)}
          payload={editor.payload}
          today={editor.today ?? editor.visitDate ?? undefined}
          isPhone={isPhone}
          readOnly={editor.readOnly}
          onJump={jumpTo}
          onSelectRegion={(region, side) =>
            editor.updatePayload((prev) => ({
              ...prev,
              chiefComplaint: {
                ...prev.chiefComplaint,
                anatomicalRegion: region,
                ...(side ? { side } : {}),
              },
            }))
          }
          onAddSecondary={(region, side) =>
            editor.updatePayload((prev) => ({
              ...prev,
              chiefComplaint: {
                ...prev.chiefComplaint,
                secondaryComplaints: [
                  ...(prev.chiefComplaint.secondaryComplaints ?? []),
                  {
                    id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    region,
                    ...(side ? { side } : {}),
                  },
                ],
              },
            }))
          }
          onAddHistory={(kind, region, side) => {
            editor.updatePayload((prev) => {
              const row = { region, ...(side ? { side } : {}) };
              const nextHistory =
                kind === 'surgery'
                  ? { ...prev.history, surgeries: [...(prev.history.surgeries ?? []), row] }
                  : { ...prev.history, traumas: [...(prev.history.traumas ?? []), row] };
              const nextStatements = prev.statements?.noRelevantHistory
                ? { ...prev.statements, noRelevantHistory: undefined }
                : prev.statements;
              return { ...prev, history: nextHistory, statements: nextStatements };
            });
            jumpTo('history');
          }}
          onSetMark={(mark) =>
            editor.updatePayload((prev) => {
              const rest = (prev.bodyChart?.segments ?? []).filter(
                (m) => m.segment !== mark.segment,
              );
              return {
                ...prev,
                bodyChart: {
                  ...prev.bodyChart,
                  segments: [...rest, mark],
                },
              };
            })
          }
          onRemoveMark={(segment) => {
            const currentMarks = editor.payload.bodyChart?.segments ?? [];
            const removedIdx = currentMarks.findIndex((m) => m.segment === segment);
            const removedMark = removedIdx >= 0 ? currentMarks[removedIdx] : undefined;
            editor.updatePayload((prev) => {
              const next = (prev.bodyChart?.segments ?? []).filter((m) => m.segment !== segment);
              const restBodyChart = { ...prev.bodyChart };
              if (next.length > 0) restBodyChart.segments = next;
              else delete restBodyChart.segments;
              return { ...prev, bodyChart: restBodyChart };
            });
            if (removedMark) {
              notifyRemove(
                formatBodyChartMarkLabel(removedMark.segment, removedMark.symptom),
                () => {
                  editor.updatePayload((prev) => {
                    const list = [...(prev.bodyChart?.segments ?? [])];
                    if (list.some((m) => m.segment === removedMark.segment)) return prev;
                    list.splice(Math.min(removedIdx, list.length), 0, removedMark);
                    return {
                      ...prev,
                      bodyChart: { ...prev.bodyChart, segments: list },
                    };
                  });
                },
              );
            }
          }}
        />
      </div>

      {/* Phone (< 744 px) sticky bottom action bar */}
      {isPhone && (
        <div
          data-testid="phone-bottom-bar"
          className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-sm"
        >
          <span
            className="inline-block min-w-[52px] text-xs font-medium text-[var(--muted)]"
            role="status"
          >
            {editor.readOnly ? 'Read-only' : saveLabel}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              data-testid="phone-bottom-chart-btn"
              aria-pressed={railOpen}
              onClick={() => setRailOpen((v) => !v)}
              className={`min-h-10 rounded-lg border px-3 text-xs font-semibold transition-colors ${railOpen
                  ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                }`}
            >
              Chart
            </Button>
            {editor.readOnly ? (
              <span className="inline-flex min-h-11 items-center rounded-full bg-[var(--moss-light)] px-4 text-xs font-semibold text-[var(--moss-strong)]">
                Completed
              </span>
            ) : (
              <Button
                type="button"
                disabled={editor.busy}
                onClick={handleRequestComplete}
                className="min-h-11 rounded-lg bg-[var(--teal)] px-5 text-sm font-semibold text-white hover:bg-[var(--teal-strong)] disabled:opacity-50"
              >
                Complete
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Soft reminder confirmation sheet at Complete (never blocking) */}
      <CompleteReminderSheet
        open={completeSheetOpen}
        items={completeReminders}
        busy={editor.busy}
        onJump={jumpTo}
        onCompleteAnyway={handleCompleteAnyway}
        onClose={() => setCompleteSheetOpen(false)}
      />
    </div>
  );
}
