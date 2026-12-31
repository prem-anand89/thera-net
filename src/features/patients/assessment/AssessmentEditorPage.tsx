import { QuickViewContext } from './QuickView';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { usePlanLock } from '@/components/PlanLock';
import { PlanSheet } from '@/components/PlanSheet';
import { ErrorNote, pillSmNeutral } from '@/components/ui';
import { PLAN_TIER_LABELS, minimumTierFor } from '@/domain/plans';
import { SEGMENT_NAMES } from '@/domain/assessment/bodyChartSegments';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { historySentence } from '@/domain/assessment/sentences/history';
import { impressionSentence } from '@/domain/assessment/sentences/impression';
import { interventionSentence } from '@/domain/assessment/sentences/intervention';
import { objectiveSentence } from '@/domain/assessment/sentences/objective';
import { planSentence } from '@/domain/assessment/sentences/plan';
import { safetyHeaderState, safetySentence } from '@/domain/assessment/sentences/safety';
import { secondarySentence } from '@/domain/assessment/sentences/secondary';
import { formatDateDM } from '@/domain/fiscalYear';
import { FollowUpDialog } from '@/features/followUp/FollowUpDialog';
import { PatientFollowUpLine } from '@/features/followUp/PatientFollowUpLine';
import { syncStatus } from '@/sync/status';
import { assessmentSelectCls, SectionShell } from './AssessmentControls';
import { AssessmentDateLine } from './AssessmentDateLine';
import { AssessmentBaselineBar } from './AssessmentBaselineBar';
import { AssessmentCompletedBanner } from './AssessmentCompletedBanner';
import { NewerCopyBanner } from '../NewerCopyBanner';
import {
  AssessmentUndoProvider,
  CompleteReminderSheet,
  getCompleteReminders,
  handleNumberEnterNav,
  useUndoRemove,
} from './AssessmentRefinements';
import { AssessmentRightRail } from './AssessmentRightRail';
import { safetyAlerts } from '@/domain/assessment/safetyAlerts';
import { AthleteBlock } from './AthleteBlock';
import { useShankLengthSave } from './useShankLengthSave';
import { ChiefComplaintSection } from './ChiefComplaintSection';
import { ConditionCard } from './ConditionCard';
import { ContextCard } from './ContextCard';
import { AttachPathwaySheet } from './AttachPathwaySheet';
import { complaintWithSurgery } from '@/domain/sports/pathwayComplaint';
import {
  areaForRegion,
  secondaryFromArea,
  withPrimaryAreas,
} from '@/domain/assessment/complaintSiteEdit';
import { FmWorkspace } from './fm/FmWorkspace';
import { fmSegmentRows } from '@/domain/fm/fmBridge';
import { FM_CARDS, fmCardHasData, type EditorView, type FmCardId } from '@/domain/fm/fmCards';
import { fmShowsAutomatically, hasFmData, readFm, withFm } from '@/domain/fm/fmPayload';
import { fmCounts } from '@/domain/fm/fmRemaining';
import { HistorySection } from './HistorySection';
import { ImpressionSection } from './ImpressionSection';
import { InterventionSection } from './InterventionSection';
import { ObjectiveSection } from './ObjectiveSection';
import { PlanSection } from './PlanSection';
import { SafetySection } from './SafetySection';
import { useAssessmentEditor, type AssessmentSectionKey } from './useAssessmentEditor';
import { athleteLine, patientAge } from '@/domain/athleteProfile';

const RAIL_STORAGE_KEY = 'theranet.assessment.railOpen';
const PHONE_MAX_WIDTH = 743;
const TABLET_MAX_WIDTH = 999;
const SHORT_LANDSCAPE_MAX_HEIGHT = 500;

const LENS_OPTIONS = [
  ['msk', 'MSK'],
  ['neuro', 'Neuro'],
  ['cardio', 'Cardio'],
  ['internal', 'Internal'],
] as const;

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
  { key: 'intervention', label: 'Treatment', sectionKeys: ['intervention'] },
  { key: 'plan', label: 'Plan', sectionKeys: ['plan'] },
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

function readViewportFlags(): {
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isShortLandscape: boolean;
} {
  if (typeof window === 'undefined') {
    return { isPhone: false, isTablet: false, isDesktop: true, isShortLandscape: false };
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  let isPhone = w > 0 && w <= PHONE_MAX_WIDTH;
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia(`(max-width: ${PHONE_MAX_WIDTH}px)`);
    if (mq && typeof mq.matches === 'boolean') {
      isPhone = mq.matches || isPhone;
    }
  }
  let isTablet = !isPhone && w > PHONE_MAX_WIDTH && w <= TABLET_MAX_WIDTH;
  if (!isPhone && typeof window.matchMedia === 'function') {
    const mqTab = window.matchMedia(
      `(min-width: ${PHONE_MAX_WIDTH + 1}px) and (max-width: ${TABLET_MAX_WIDTH}px)`
    );
    if (mqTab && typeof mqTab.matches === 'boolean') {
      isTablet = mqTab.matches || isTablet;
    }
  }
  const isDesktop = !isPhone && !isTablet;
  const isShortLandscape = h > 0 && h <= SHORT_LANDSCAPE_MAX_HEIGHT;
  return { isPhone, isTablet, isDesktop, isShortLandscape };
}

function useViewportFlags(): {
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isShortLandscape: boolean;
} {
  const [flags, setFlags] = useState(readViewportFlags);

  useEffect(() => {
    const update = () => setFlags(readViewportFlags());
    update();
    window.addEventListener('resize', update);
    const mqPhone =
      typeof window.matchMedia === 'function'
        ? window.matchMedia(`(max-width: ${PHONE_MAX_WIDTH}px)`)
        : null;
    const mqTab =
      typeof window.matchMedia === 'function'
        ? window.matchMedia(
            `(min-width: ${PHONE_MAX_WIDTH + 1}px) and (max-width: ${TABLET_MAX_WIDTH}px)`
          )
        : null;
    mqPhone?.addEventListener?.('change', update);
    mqTab?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      mqPhone?.removeEventListener?.('change', update);
      mqTab?.removeEventListener?.('change', update);
    };
  }, []);

  return flags;
}

function readOfflineState(): boolean {
  const navOff = typeof navigator !== 'undefined' && navigator.onLine === false;
  const sync = syncStatus.get();
  return navOff || sync.online === false || ((sync.pending ?? 0) > 0 && Boolean(sync.error));
}

function useOfflineState(): boolean {
  const [offline, setOffline] = useState(readOfflineState);

  useEffect(() => {
    const update = () => setOffline(readOfflineState());
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    const unsub = syncStatus.subscribe(update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      unsub();
    };
  }, []);

  return offline;
}

function formatSavedTime(iso: string | null | undefined, tz?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      // The clinic's zone; without one, the device's own (never a hard-coded India zone, CLAUDE.md).
      timeZone: tz || undefined,
    }).format(d);
  } catch {
    return d.toTimeString().slice(0, 5);
  }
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
export function AssessmentEditorPage({ onNoteIdTaken }: { onNoteIdTaken?: (noteId: string) => void } = {}) {
  // "Open the newer copy" starts the editor over: every card keeps its own started rows, and none may stay from the old copy.
  const [copy, setCopy] = useState(0);
  return (
    <AssessmentUndoProvider key={copy}>
      <AssessmentEditorInner onNoteIdTaken={onNoteIdTaken} onOpenNewerCopy={() => setCopy((c) => c + 1)} />
    </AssessmentUndoProvider>
  );
}

function AssessmentEditorInner({
  onNoteIdTaken,
  onOpenNewerCopy,
}: {
  onNoteIdTaken?: (noteId: string) => void;
  onOpenNewerCopy?: () => void;
}) {
  const navigate = useNavigate();
  const notifyRemove = useUndoRemove();
  const { isPhone, isTablet, isDesktop, isShortLandscape } = useViewportFlags();
  const isOffline = useOfflineState();
  const { patientId, noteId } = useParams({ strict: false }) as {
    patientId: string;
    noteId?: string;
  };
  const {
    visitId,
    appointmentId,
    from: backTo,
  } = useSearch({ strict: false }) as {
    visitId?: string;
    appointmentId?: string;
    from?: PatientProfileBackTarget;
  };

  const handleNoteIdResolved = useCallback(
    (resolvedId: string) => {
      if (noteId === resolvedId) return;
      onNoteIdTaken?.(resolvedId);
      void navigate({
        // Not leaving: the same editor stays open, so typing since the save is no reason to ask.
        ignoreBlocker: true,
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
    [navigate, patientId, noteId, visitId, appointmentId, backTo, onNoteIdTaken]
  );

  // Completing keeps you on the (now read-only) note with a quiet banner; saving a draft still leaves for the profile.
  const [justCompleted, setJustCompleted] = useState(false);
  const [baselineDismissed, setBaselineDismissed] = useState(false);
  const [pathwaySheetOpen, setPathwaySheetOpen] = useState(false);
  const [followUpSuggestion, setFollowUpSuggestion] = useState<{ on: string; note: string } | null>(null);
  const bannerWrapRef = useRef<HTMLDivElement | null>(null);

  const handleSaved = useCallback(
    (savedStatus: 'draft' | 'completed') => {
      if (savedStatus === 'completed') {
        setJustCompleted(true);
        return;
      }
      void navigate({
        to: '/patients/$patientId',
        params: { patientId },
        search: backTo ? { from: backTo } : undefined,
      });
    },
    [navigate, patientId, backTo]
  );

  const editor = useAssessmentEditor({
    patientId,
    noteId,
    visitId: visitId ?? null,
    appointmentId: appointmentId ?? null,
    onNoteIdResolved: handleNoteIdResolved,
    onSaved: handleSaved,
  });
  const { save: saveShankLength, error: shankSaveError } = useShankLengthSave(editor.patient, editor.updatePayload);

  const [railOpen, setRailOpen] = useState<boolean>(readInitialRailOpen);
  useEffect(() => {
    if (justCompleted) bannerWrapRef.current?.scrollIntoView?.({ block: 'start' });
  }, [justCompleted]);
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [focusMenuOpen, setFocusMenuOpen] = useState(false);
  const [alertPopoverOpen, setAlertPopoverOpen] = useState(false);
  const [completeSheetOpen, setCompleteSheetOpen] = useState(false);
  // Printing is on a bigger plan: offered to an admin on a finished note only, never while one is being written. The
  // sheet sits at the page's end so it does not close with the menu.
  const [printOfferOpen, setPrintOfferOpen] = useState(false);
  const printLocked = usePlanLock({ feature: 'notePrinting' }) !== null;
  const printOnBiggerPlan = printLocked && Boolean(editor.persistedNoteId) && editor.readOnly && editor.status === 'completed';
  const focusWrapRef = useRef<HTMLDivElement | null>(null);
  const alertWrapRef = useRef<HTMLDivElement | null>(null);
  const desktopMenuRef = useRef<HTMLDivElement | null>(null);
  const [desktopMenuOpen, setDesktopMenuOpen] = useState(false);
  const [confirmRemoveFm, setConfirmRemoveFm] = useState(false);
  const [activeSection, setActiveSection] = useState<AssessmentSectionKey>('chiefComplaint');
  const [activeFmCard, setActiveFmCard] = useState<FmCardId>('fm-card-segments');
  // Core | FM switch (N1): lives in the pinned section strip once FM is added or holds data.
  const [editorView, setEditorView] = useState<EditorView>('core');
  const [fmAdded, setFmAdded] = useState(false);
  // An editable re-assessment of an episode with FM visits shows Core | FM by itself, unless FM was removed on this note.
  const fmAuto = fmShowsAutomatically({
    noteMode: editor.noteMode,
    readOnly: editor.readOnly,
    earlierFmVisitCount: editor.earlierFmVisits?.length ?? 0,
    fmDismissed: editor.payload.fmDismissed,
  });
  const hasFm = hasFmData(editor.payload) || (!editor.fmLocked && (fmAdded || fmAuto));
  const fmWithData = hasFmData(editor.payload);
  const canRemoveFm = hasFm && !editor.readOnly;
  const inFm = editorView === 'fm' && hasFm;
  // One form: extras wait behind a "+" in their own place until "Expand all" opens the whole form.
  const [showAll, setShowAll] = useState(false);
  const quick = !editor.readOnly && !showAll;
  const fmGradedCount = fmCounts(readFm(editor.payload)).graded;
  const fmCardsData = useMemo(() => fmCardHasData(editor.payload), [editor.payload]);
  const complaintSegments = useMemo(() => fmSegmentRows(editor.payload).length, [editor.payload]);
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
  const fmPillRefs = useRef<Map<FmCardId, HTMLSpanElement>>(new Map());
  const initializedOpenRef = useRef(false);
  const pendingScrollKeyRef = useRef<AssessmentSectionKey | null>(null);
  const viewScrollRef = useRef<{ core: number; fm: number | null }>({ core: 0, fm: null });
  const pendingViewScrollRef = useRef<EditorView | null>(null);

  // Open section(s): defaults to single-section accordion; Expand all / Collapse all lets clinicians open or fold every section at once.
  const [openSections, setOpenSections] = useState<ReadonlySet<AssessmentSectionKey>>(
    () => new Set<AssessmentSectionKey>(['chiefComplaint'])
  );

  // The v1.4 editor hides Shell's phone bottom nav (`editorFocus`, replaced by this page's own
  // bottom action bar). Scoped strictly to this page and cleaned up on unmount.
  useEffect(() => {
    document.documentElement.dataset.editorFocus = '1';
    return () => {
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

  // Close the phone/tablet ⋯ menu on Escape or when crossing onto desktop (>= 1000px).
  useEffect(() => {
    if (isDesktop && overflowMenuOpen) setOverflowMenuOpen(false);
    if (!overflowMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOverflowMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop, overflowMenuOpen]);

  // Close Focus dropdown on Escape or outside tap.
  useEffect(() => {
    if (!focusMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFocusMenuOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (focusWrapRef.current && !focusWrapRef.current.contains(e.target as Node)) {
        setFocusMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [focusMenuOpen]);

  // Close Safety alert popover on Escape or outside tap.
  useEffect(() => {
    if (!alertPopoverOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setAlertPopoverOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (alertWrapRef.current && !alertWrapRef.current.contains(e.target as Node)) {
        setAlertPopoverOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [alertPopoverOpen]);

  // Close desktop ⋯ menu on Escape or outside tap, and manage focus on open / Escape.
  useEffect(() => {
    if (!desktopMenuOpen) return;
    desktopMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDesktopMenuOpen(false);
        desktopMenuRef.current
          ?.querySelector<HTMLButtonElement>('[data-testid="desktop-header-menu-btn"]')
          ?.focus();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (desktopMenuRef.current && !desktopMenuRef.current.contains(e.target as Node)) {
        setDesktopMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [desktopMenuOpen]);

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
    [editor.payload]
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
      { rootMargin: '-120px 0px -55% 0px', threshold: 0 }
    );

    for (const key of ALL_SECTION_KEYS) {
      const el = document.getElementById(`sec-${key}`);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [editor.ready, editor.patient]);

  // FM scroll-spy: highlight the pill for whichever FM card is currently in view, using the measured pinned-bar height.
  useEffect(() => {
    if (!inFm || !editor.ready || !editor.patient || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const rootStyle = typeof window !== 'undefined' ? getComputedStyle(document.documentElement) : null;
    const rawAppH = rootStyle?.getPropertyValue('--app-header-h').trim() ?? '';
    const rootPx = parseFloat(rootStyle?.fontSize ?? '') || 16;
    const appHeaderH = rawAppH.endsWith('rem')
      ? parseFloat(rawAppH) * rootPx
      : parseFloat(rawAppH) || 56;
    const pinnedTop = Math.round(appHeaderH + (barHeight ?? 80));
    const visible = new Set<FmCardId>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id as FmCardId;
          if (!FM_CARDS.some((c) => c.id === id)) continue;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        if (Date.now() < skipSpyUntilRef.current) return;
        const firstVisible = FM_CARDS.find((c) => visible.has(c.id))?.id;
        if (firstVisible) setActiveFmCard(firstVisible);
      },
      { rootMargin: `-${pinnedTop}px 0px -55% 0px`, threshold: 0 }
    );
    for (const c of FM_CARDS) {
      const el = document.getElementById(c.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [inFm, editor.ready, editor.patient, barHeight]);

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
  }, [updateStripFade, isPhone, isTablet, isShortLandscape, editor.ready, inFm, hasFm]);

  // Keep the active section (or FM card) pill scrolled into view on narrow screens.
  useEffect(() => {
    if (!isPhone && !isTablet) return;
    const pillWrap = inFm
      ? fmPillRefs.current.get(activeFmCard)
      : pillRefs.current.get(
          SECTION_STRIP.find((item) => item.sectionKeys.includes(activeSection))?.key ??
            activeSection
        );
    pillWrap?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [activeSection, activeFmCard, inFm, isPhone, isTablet]);

  // Header alerts omit Impression Precaution (usually multi-sentence patient dos/don'ts; kept in Impression,
  // Intervention risk strip, rail, and print) so true medical contraindications stay front and centre (H1).
  const alerts = useMemo(() => {
    const all = safetyAlerts(editor.payload, { includePrecaution: false, onDate: editor.fmVisitDate });
    return [...all.filter((a) => a.tone === 'concern'), ...all.filter((a) => a.tone !== 'concern')];
  }, [editor.payload, editor.fmVisitDate]);

  const headerState = useMemo(() => safetyHeaderState(editor.payload), [editor.payload]);

  const touchedCount = useMemo(
    () =>
      ALL_SECTION_KEYS.filter((k) =>
        k === 'chiefComplaint'
          ? Boolean(summaries.chiefComplaint || summaries.secondary)
          : Boolean(summaries[k])
      ).length,
    [summaries]
  );

  const completeReminders = useMemo(
    () => getCompleteReminders(editor.payload, summaries),
    [editor.payload, summaries]
  );
  const hasRedFlagYes = completeReminders.some((item) => item.tone === 'concern');

  const inProgressSaveStatus: 'draft' | 'completed' = editor.reopened ? 'completed' : 'draft';

  function handleReopen() {
    setJustCompleted(false);
    setOverflowMenuOpen(false);
    void editor.reopen();
  }

  function handleRequestComplete() {
    const commit = () => (editor.reopened ? editor.finishEditing() : editor.save('completed'));
    const hasRegion = Boolean(
      editor.payload.chiefComplaint.anatomicalRegion ||
      editor.payload.chiefComplaint.complaintAreas?.length
    );
    const hasSystemic = Boolean(editor.payload.chiefComplaint.systemicSymptoms?.length);
    if (!hasRegion && !hasSystemic) {
      void commit();
      return;
    }
    if (completeReminders.length === 0) {
      void commit();
      return;
    }
    setCompleteSheetOpen(true);
  }

  function handleCompleteAnyway() {
    setCompleteSheetOpen(false);
    if (editor.reopened) {
      void editor.finishEditing(hasRedFlagYes ? { skipRedFlagConfirm: true } : undefined);
    } else if (hasRedFlagYes) {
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

  // Scroll after React commits folding a tall section (or switching from FM back to Core) so the target lands cleanly under the sticky strip.
  useEffect(() => {
    if (editorView === 'fm') return;
    const target = pendingScrollKeyRef.current;
    if (!target) return;
    pendingScrollKeyRef.current = null;
    scrollSectionIntoView(target);
  }, [openSections, editorView, scrollSectionIntoView]);

  // Restore each view's own scroll position when switching Core ↔ FM (first FM open starts at the top of the FM cards).
  useEffect(() => {
    const targetView = pendingViewScrollRef.current;
    if (!targetView || targetView !== editorView) return;
    pendingViewScrollRef.current = null;
    if (pendingScrollKeyRef.current) return;
    const saved = viewScrollRef.current[targetView];
    if (saved !== null) {
      window.scrollTo?.(0, saved);
    } else if (targetView === 'fm') {
      const first = document.getElementById(FM_CARDS[0].id);
      if (typeof first?.scrollIntoView === 'function') {
        first.scrollIntoView({ behavior: 'auto', block: 'start' });
      } else {
        window.scrollTo?.(0, 0);
      }
    }
  }, [editorView]);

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
    setShowAll(true);
    setOpenSections(new Set(ALL_SECTION_KEYS));
  }

  function collapseAllSections() {
    setShowAll(false);
    setOpenSections(new Set());
  }

  async function handlePrint() {
    if (!editor.persistedNoteId) return;
    if (!editor.readOnly && editor.isDirty) {
      const ok = await editor.save(inProgressSaveStatus, { stay: true });
      if (!ok) return;
    }
    setOverflowMenuOpen(false);
    void navigate({
      to: '/patients/$patientId/notes/$noteId/print',
      params: { patientId, noteId: editor.persistedNoteId },
      search: {
        ...(backTo ? { from: backTo } : {}),
        returnToNote: '1',
      },
    });
  }

  async function handlePatientSummary() {
    if (!editor.persistedNoteId) return;
    if (!editor.readOnly && editor.isDirty) {
      const ok = await editor.save(inProgressSaveStatus, { stay: true });
      if (!ok) return;
    }
    setOverflowMenuOpen(false);
    void navigate({
      to: '/patients/$patientId/notes/$noteId/summary',
      params: { patientId, noteId: editor.persistedNoteId },
      search: backTo ? { from: backTo } : {},
    });
  }

  async function handleExit() {
    if (!editor.readOnly && editor.isDirty && !editor.isEmpty) {
      const ok = await editor.save(inProgressSaveStatus, { stay: true });
      if (!ok) {
        if (!confirm('You have unsaved changes on this assessment. Leave without saving?')) {
          return;
        }
        editor.bypassNextBlock();
      }
    }
    void navigate({
      to: '/patients/$patientId',
      params: { patientId },
      search: backTo ? { from: backTo } : undefined,
    });
  }

  function switchEditorView(next: EditorView) {
    if (next === editorView) return;
    viewScrollRef.current[editorView] = typeof window !== 'undefined' ? window.scrollY : 0;
    pendingViewScrollRef.current = next;
    setEditorView(next);
  }

  function jumpTo(key: AssessmentSectionKey) {
    skipSpyUntilRef.current = Date.now() + 600;
    setActiveSection(key);
    const switchingFromFm = editorView === 'fm';
    if (switchingFromFm) {
      viewScrollRef.current.fm = typeof window !== 'undefined' ? window.scrollY : 0;
      pendingViewScrollRef.current = null;
      setEditorView('core');
    }
    const next = openSections.size > 1 ? new Set([...openSections, key]) : new Set([key]);
    const changed = next.size !== openSections.size || [...next].some((k) => !openSections.has(k));
    if (changed || switchingFromFm) {
      // Opening the target folds the section you were in (or unhides Core from FM); scroll only after render commits.
      pendingScrollKeyRef.current = key;
      if (changed) setOpenSections(next);
    } else {
      scrollSectionIntoView(key);
    }
  }

  function removeFmNow() {
    const before = readFm(editor.payload);
    editor.updatePayload((prev) => ({
      ...withFm(prev, undefined),
      ...(prev.noteMode === 'followup' ? { fmDismissed: true } : {}),
    }));
    setFmAdded(false);
    setEditorView('core');
    setConfirmRemoveFm(false);
    if (before) {
      notifyRemove('Fascial Manipulation', () => {
        editor.updatePayload((prev) => {
          const { fmDismissed: _dismissed, ...rest } = withFm(prev, before);
          void _dismissed;
          return rest;
        });
        setFmAdded(true);
      });
    }
  }

  function requestRemoveFm() {
    setOverflowMenuOpen(false);
    setDesktopMenuOpen(false);
    if (fmWithData) setConfirmRemoveFm(true);
    else removeFmNow();
  }

  function jumpToFmCard(id: FmCardId) {
    skipSpyUntilRef.current = Date.now() + 600;
    setActiveFmCard(id);
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const el = document.getElementById(id);
    if (typeof el?.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  }

  if (!editor.canViewClinicalNotes) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <ErrorNote message="You do not have permission to view clinical assessments." />
      </div>
    );
  }

  if (editor.notFound) {
    return (
      <div className="mx-auto max-w-2xl space-y-3 p-6 text-sm" data-testid="assessment-not-found">
        <p className="text-[var(--muted)]">
          This note was not found or has not synced to this device yet.
        </p>
        <Button
          type="button"
          onClick={() =>
            void navigate({
              to: '/patients/$patientId',
              params: { patientId },
              search: backTo ? { from: backTo } : undefined,
            })
          }
        >
          Back to the patient
        </Button>
      </div>
    );
  }

  if (!editor.ready || !editor.patient) {
    return (
      <div className="mx-auto max-w-5xl p-6 text-sm text-[var(--muted)]">Loading assessment…</div>
    );
  }

  const lenses = editor.payload.lenses ?? {
    msk: true,
    neuro: false,
    cardio: false,
    internal: false,
  };
  const activeLensLabels = LENS_OPTIONS.filter(([key]) => Boolean(lenses[key])).map(
    ([, label]) => label
  );
  const lensSummary =
    activeLensLabels.length === 0
      ? 'None'
      : activeLensLabels.length <= 2
        ? activeLensLabels.join(' + ')
        : `${activeLensLabels[0]} +${activeLensLabels.length - 1}`;

  const ageSex = [
    patientAge(editor.patient) != null ? String(patientAge(editor.patient)) : null,
    editor.patient.sex ?? null,
  ]
    .filter(Boolean)
    .join(' ');
  const desktopMeta = [ageSex, editor.patient.mrno || null].filter(Boolean).join(' · ');
  const assessmentTypeDesktop =
    editor.noteMode === 'followup' ? 'Re-assessment' : 'Initial assessment';
  const assessmentTypeCompact = editor.noteMode === 'followup' ? 'Re-assessment' : 'Initial';
  const compactSubtitlePrefix = [ageSex, assessmentTypeCompact].filter(Boolean).join(' · ');

  const hasRedFlagAlert = alerts.some((a) => a.tone === 'concern');
  const chartMarkCount = editor.payload.bodyChart?.segments?.length ?? 0;
  const completeReady = touchedCount >= 5;
  const completeToneCls = completeReady
    ? 'bg-[var(--teal)] text-white hover:bg-[var(--teal-strong)]'
    : 'border border-[var(--teal)] bg-[var(--surface)] text-[var(--teal-strong)] hover:bg-[var(--teal-mist)]';

  const savedTime = formatSavedTime(editor.lastSavedAt, editor.clinicTimezone);
  const saveStatusEl =
    editor.saveIndicator === 'failed' ? (
      <span
        role="status"
        data-testid="save-status"
        title={editor.syncError ?? undefined}
        className="shrink-0 text-xs font-semibold text-[var(--rust)]"
      >
        Not synced
      </span>
    ) : editor.readOnly ? (
      <span
        role="status"
        data-testid="save-status"
        className="shrink-0 text-xs font-medium text-[var(--muted)]"
      >
        Read-only
      </span>
    ) : !editor.therapistId ? (
      <span
        role="status"
        data-testid="save-status"
        className="shrink-0 text-xs font-semibold text-[var(--amber-strong)]"
      >
        Choose the attending therapist to save
      </span>
    ) : editor.error ? (
      <span role="status" data-testid="save-status" className="inline-flex shrink-0 items-center">
        <Button
          type="button"
          disabled={editor.busy}
          onClick={() => void editor.save(inProgressSaveStatus)}
          className="inline-flex shrink-0 items-center text-xs font-semibold text-[var(--rust)] hover:underline disabled:opacity-50"
        >
          Not saved — Retry
        </Button>
      </span>
    ) : editor.saveIndicator === 'saving' || editor.busy ? (
      <span
        role="status"
        data-testid="save-status"
        className="shrink-0 text-xs font-medium text-[var(--muted)]"
      >
        Saving…
      </span>
    ) : isOffline ? (
      <span
        role="status"
        data-testid="save-status"
        className="truncate text-xs font-medium text-[var(--amber-strong)]"
      >
        Offline — saved on this device
      </span>
    ) : editor.saveIndicator === 'unsaved' ? (
      <span
        role="status"
        data-testid="save-status"
        className="shrink-0 text-xs font-medium text-[var(--muted)]"
      >
        Unsaved
      </span>
    ) : (
      <span
        role="status"
        data-testid="save-status"
        className="font-num shrink-0 text-xs font-medium tabular-nums text-[var(--moss-strong)]"
      >
        {savedTime ? `✓ Saved ${savedTime}` : '✓ Saved'}
      </span>
    );

  function toggleLens(key: (typeof LENS_OPTIONS)[number][0]) {
    const active = Boolean(lenses[key]);
    editor.updatePayload((prev) => ({
      ...prev,
      lenses: {
        msk: prev.lenses?.msk ?? true,
        neuro: prev.lenses?.neuro ?? false,
        cardio: prev.lenses?.cardio ?? false,
        internal: prev.lenses?.internal ?? false,
        [key]: !active,
      },
    }));
    setFocusMenuOpen(false);
  }

  const focusChipEl = (
    <div ref={focusWrapRef} className="relative inline-flex shrink-0">
      <Button
        type="button"
        data-testid="focus-lens-btn"
        disabled={editor.readOnly}
        aria-haspopup="dialog"
        aria-expanded={focusMenuOpen}
        onClick={() => setFocusMenuOpen((v) => !v)}
        className={
          isDesktop
            ? 'inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)] disabled:opacity-50'
            : 'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-hint font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-mist)] disabled:opacity-50'
        }
      >
        <span>{isDesktop ? `Focus: ${lensSummary}` : lensSummary}</span>
        <span aria-hidden="true" className="text-hint text-[var(--muted)]">
          ▾
        </span>
      </Button>

      {focusMenuOpen && (
        <div
          role="dialog"
          aria-label="Clinical focus"
          data-testid="focus-lens-menu"
          className="absolute left-0 top-full z-40 mt-1.5 w-56 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg"
        >
          <div className="mb-1.5 px-1 text-hint font-semibold uppercase tracking-wider text-[var(--muted)]">
            Clinical focus
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {LENS_OPTIONS.map(([key, label]) => {
              const active = Boolean(lenses[key]);
              return (
                <Button
                  key={key}
                  type="button"
                  disabled={editor.readOnly}
                  aria-pressed={active}
                  onClick={() => toggleLens(key)}
                  className={`flex min-h-11 items-center justify-center rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    active
                      ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                  }`}
                >
                  {label}
                </Button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const compactAlertBadgeEl =
    alerts.length > 0 ? (
      <div ref={alertWrapRef} className="relative inline-flex shrink-0">
        <Button
          type="button"
          data-testid="header-safety-badge"
          aria-expanded={alertPopoverOpen}
          aria-label={`${alerts.length} safety ${alerts.length === 1 ? 'alert' : 'alerts'}`}
          onClick={() => setAlertPopoverOpen((v) => !v)}
          className={`font-num inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-hint font-semibold tabular-nums ${
            hasRedFlagAlert
              ? 'border-[var(--rust)]/45 bg-[var(--rust-light)] text-[var(--rust-text)]'
              : 'border-[var(--amber)]/40 bg-[var(--amber-light)] text-[var(--amber-strong)]'
          }`}
        >
          <span aria-hidden="true">⚠</span>
          <span>{alerts.length}</span>
        </Button>

        {alertPopoverOpen && (
          <div
            role="dialog"
            aria-label="Safety alerts"
            data-testid="header-safety-popover"
            className="fixed inset-x-4 top-[calc(var(--app-header-h,3.5rem)+3.5rem)] z-40 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-lg tab:absolute tab:inset-x-auto tab:left-0 tab:top-full tab:mt-1.5 tab:w-72"
          >
            <div className="mb-1.5 text-hint font-bold uppercase tracking-wider text-[var(--muted)]">
              Safety alerts
            </div>
            <ul className="space-y-1.5">
              {alerts.map((a, idx) => (
                <li
                  key={`${a.label}-${idx}`}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                    a.tone === 'concern'
                      ? 'border-[var(--rust)]/35 bg-[var(--rust-light)] text-[var(--rust-text)]'
                      : 'border-[var(--amber)]/35 bg-[var(--amber-light)] text-[var(--amber-strong)]'
                  }`}
                >
                  <span className="font-semibold">{a.label}:</span> {a.text}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    ) : null;

  // Section strip element (Row 2): kept sticky under the header on normal viewports, allowed to scroll
  // away on short landscape screens (<= 500px tall) so >= 60% viewport height stays free for the form.
  const sectionStripEl = (
    <div
      className={`relative flex items-center border-t border-[var(--border)]/70 ${
        isShortLandscape ? '-mx-4 border-b bg-[var(--surface)] px-4' : ''
      }`}
    >
      {hasFm && (
        <>
          <span
            role="tablist"
            aria-label="Note parts"
            data-testid="fm-strip-switch"
            className="mr-1.5 inline-flex shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!inFm}
              onClick={() => switchEditorView('core')}
              className={`inline-flex items-center px-2.5 text-xs font-semibold transition-colors ${isPhone ? 'min-h-9' : 'py-1'} ${
                !inFm
                  ? 'bg-[var(--ink)] text-[var(--surface)]'
                  : 'text-[var(--ink)] hover:bg-[var(--paper)]'
              }`}
            >
              Core
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inFm}
              onClick={() => switchEditorView('fm')}
              className={`inline-flex items-center gap-1 border-l border-[var(--border)] px-2.5 text-xs font-semibold transition-colors ${isPhone ? 'min-h-9' : 'py-1'} ${
                inFm
                  ? 'bg-[var(--ink)] text-[var(--surface)]'
                  : 'text-[var(--ink)] hover:bg-[var(--paper)]'
              }`}
            >
              FM
              {fmGradedCount > 0 && (
                <span
                  className={`font-num rounded-full px-1.5 text-hint tabular-nums ${
                    inFm
                      ? 'bg-white/20 text-[var(--surface)]'
                      : 'bg-[var(--teal-light)] text-[var(--teal-strong)]'
                  }`}
                >
                  {fmGradedCount}
                </span>
              )}
            </button>
          </span>
          <span aria-hidden="true" className="mr-1.5 h-5 w-px shrink-0 bg-[var(--border)]" />
        </>
      )}
      {isPhone && !inFm && (
        <span
          data-testid="phone-strip-progress"
          aria-label={`${touchedCount} of 7 sections recorded`}
          className="font-num mx-2 shrink-0 text-xs font-semibold tabular-nums text-[var(--muted)]"
        >
          {touchedCount}/{ALL_SECTION_KEYS.length}
        </span>
      )}
      <div className="relative min-w-0 flex-1">
        <nav
          ref={stripNavRef}
          onScroll={updateStripFade}
          aria-label={inFm ? 'FM cards' : 'Assessment sections'}
          data-testid="section-strip"
          className={`flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${isPhone ? 'py-0.5 pr-6' : 'py-1.5'}`}
        >
          {inFm
            ? FM_CARDS.map((card) => {
                const hasContent = fmCardsData[card.id];
                const state: 'filled' | 'empty' = hasContent ? 'filled' : 'empty';
                const isActive = activeFmCard === card.id;
                return (
                  <span
                    key={card.id}
                    ref={(el) => {
                      if (el) fmPillRefs.current.set(card.id, el);
                      else fmPillRefs.current.delete(card.id);
                    }}
                    className="shrink-0"
                  >
                    <Button
                      type="button"
                      data-state={state}
                      aria-current={isActive ? 'location' : undefined}
                      onClick={() => jumpToFmCard(card.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border text-xs font-medium transition-colors ${isPhone ? 'min-h-9 px-2.5 py-1.5' : 'px-3 py-1'} ${
                        isActive
                          ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isActive
                            ? hasContent
                              ? 'bg-white'
                              : 'bg-white/45'
                            : hasContent
                              ? 'bg-[var(--teal)]'
                              : 'bg-[var(--border)]'
                        }`}
                      />
                      <span>{card.label}</span>
                    </Button>
                  </span>
                );
              })
            : SECTION_STRIP.map((item) => {
                const hasContent = item.sectionKeys.some((k) =>
                  k === 'chiefComplaint'
                    ? Boolean(summaries.chiefComplaint || summaries.secondary)
                    : Boolean(summaries[k])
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
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border text-xs font-medium transition-colors ${isPhone ? 'min-h-9 px-2.5 py-1.5' : 'px-3 py-1'} ${
                        isActive
                          ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        // On the active (dark teal) pill the dot is white so it stays visible.
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          isActive
                            ? hasContent
                              ? 'bg-white'
                              : 'bg-white/45'
                            : hasContent
                              ? 'bg-[var(--teal)]'
                              : 'bg-[var(--border)]'
                        }`}
                      />
                      <span>{item.label}</span>
                    </Button>
                  </span>
                );
              })}
        </nav>

        {/* Left-edge fade when pills have scrolled off to the left (phone & narrow tablet) */}
        {(isPhone || isTablet) && stripHasLeftOverflow && (
          <div
            aria-hidden="true"
            data-testid="strip-left-fade"
            className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-[var(--surface)] to-transparent"
          />
        )}

        {/* Right-edge fade while more pills sit off-screen (phone & narrow tablet) */}
        {(isPhone || isTablet) && stripHasRightOverflow && (
          <div
            aria-hidden="true"
            data-testid="strip-right-fade"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--surface)] to-transparent"
          />
        )}
      </div>

      {isTablet && !inFm && (
        <span
          data-testid="strip-position"
          className="font-num ml-2 shrink-0 text-xs tabular-nums text-[var(--muted)]"
        >
          {touchedCount}/{ALL_SECTION_KEYS.length} recorded
        </span>
      )}

      {isDesktop && !inFm && (
        <div className="ml-3 flex shrink-0 items-center gap-2.5 text-xs text-[var(--muted)]">
          <span data-testid="strip-position" className="font-num tabular-nums">
            {touchedCount}/{ALL_SECTION_KEYS.length} recorded
          </span>
          <span aria-hidden="true" className="h-3.5 w-px bg-[var(--border)]" />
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
          <span aria-hidden="true" className="h-3.5 w-px bg-[var(--border)]" />
          <PatientFollowUpLine
            patient={editor.patient}
            label="Follow-up:"
            emptyText="not set"
            compact
          />
        </div>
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
        className={`sticky top-[var(--app-header-h,3.5rem)] z-20 -mx-4 border-b border-[var(--border)] bg-[var(--surface)] px-4 ${
          isShortLandscape ? 'py-1' : 'pt-1 tab:pt-2'
        } max-sm:-mt-[max(0.75rem,env(safe-area-inset-top))] max-sm:pt-[max(0.25rem,env(safe-area-inset-top))]`}
      >
        {isPhone ? (
          /* Phone (< 744 px): back · name + ⚠ badge over "34 F · Initial · MSK ▾" · ⋯ menu */
          <div data-testid="phone-header-row" className="flex items-center gap-2 pb-1">
            <Button
              type="button"
              disabled={editor.busy}
              onClick={() => void handleExit()}
              aria-label={`Back to ${editor.patient.name}`}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-base font-medium text-[var(--ink)] hover:border-[var(--teal)] disabled:opacity-50"
            >
              ←
            </Button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-display truncate text-sm font-semibold leading-tight text-[var(--ink)]">
                  {editor.patient.name}
                </span>
                {compactAlertBadgeEl}
                {editor.status === 'completed' && (
                  <span
                    data-testid="assessment-status-chip"
                    className={`shrink-0 rounded-full px-1.5 py-0.25 text-hint font-semibold ${
                      editor.reopened
                        ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]'
                        : 'bg-[var(--moss-light)] text-[var(--moss-strong)]'
                    }`}
                  >
                    {editor.reopened ? 'Completed · editing' : 'Completed'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-hint leading-tight text-[var(--muted)]">
                <span className="truncate">{compactSubtitlePrefix}</span>
                <span aria-hidden="true">·</span>
                {focusChipEl}
              </div>
            </div>

            <Button
              type="button"
              data-testid="phone-header-menu-btn"
              aria-label="More options"
              aria-haspopup="menu"
              aria-expanded={overflowMenuOpen}
              onClick={() => setOverflowMenuOpen((v) => !v)}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-lg font-bold text-[var(--ink)] hover:border-[var(--teal)]"
            >
              ⋯
            </Button>
          </div>
        ) : isTablet ? (
          /* iPad portrait / narrow tablet (744–999 px): back · identity + ⚠ + subtitle · save status · Body chart · ⋯ · Complete */
          <div
            data-testid="tablet-header-row"
            className={`flex flex-nowrap items-center gap-2 ${isShortLandscape ? 'py-0.5' : 'pb-1.5'}`}
          >
            <Button
              type="button"
              disabled={editor.busy}
              onClick={() => void handleExit()}
              aria-label={`Back to ${editor.patient.name}`}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-base font-medium text-[var(--ink)] hover:border-[var(--teal)] disabled:opacity-50"
            >
              ←
            </Button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-display truncate text-sm font-semibold leading-tight text-[var(--ink)]">
                  {editor.patient.name}
                </span>
                {compactAlertBadgeEl}
                {editor.status === 'completed' && (
                  <span
                    data-testid="assessment-status-chip"
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-hint font-semibold ${
                      editor.reopened
                        ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]'
                        : 'bg-[var(--moss-light)] text-[var(--moss-strong)]'
                    }`}
                  >
                    {editor.reopened ? 'Completed · editing' : 'Completed'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-hint leading-tight text-[var(--muted)]">
                <span className="truncate">{compactSubtitlePrefix}</span>
                <span aria-hidden="true">·</span>
                {focusChipEl}
              </div>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2">
              {!editor.readOnly && <div className="max-w-[160px] truncate">{saveStatusEl}</div>}

              <Button
                type="button"
                data-testid="header-chart-btn"
                aria-pressed={railOpen}
                onClick={() => setRailOpen((v) => !v)}
                className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  railOpen
                    ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                }`}
              >
                <span>Body chart</span>
                {chartMarkCount > 0 && (
                  <span
                    data-testid="chart-mark-count"
                    className={`font-num inline-flex min-w-[18px] items-center justify-center rounded-full px-1 text-hint font-bold tabular-nums ${
                      railOpen
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--teal-mist)] text-[var(--teal-strong)]'
                    }`}
                  >
                    {chartMarkCount}
                  </span>
                )}
              </Button>

              <Button
                type="button"
                data-testid="tablet-header-menu-btn"
                aria-label="More options"
                aria-haspopup="menu"
                aria-expanded={overflowMenuOpen}
                onClick={() => setOverflowMenuOpen((v) => !v)}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-lg font-bold text-[var(--ink)] hover:border-[var(--teal)]"
              >
                ⋯
              </Button>

              {editor.canReopen && (
                <Button
                  type="button"
                  data-testid="header-reopen-btn"
                  disabled={editor.busy}
                  onClick={handleReopen}
                  className="min-h-11 shrink-0 rounded-lg border border-[var(--teal)] bg-[var(--surface)] px-3.5 text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-mist)] disabled:opacity-50"
                >
                  Edit
                </Button>
              )}

              {!editor.readOnly && (
                <Button
                  type="button"
                  data-testid="header-complete-btn"
                  data-variant={completeReady ? 'solid' : 'outlined'}
                  disabled={editor.busy}
                  onClick={handleRequestComplete}
                  className={`min-h-11 shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors disabled:opacity-50 ${completeToneCls}`}
                >
                  {editor.reopened ? 'Finish editing' : 'Complete'}
                </Button>
              )}
            </div>
          </div>
        ) : (
          /* Desktop (>= 1000 px): strictly single-row header (H2b) */
          <div
            data-testid="desktop-header-row"
            className={`flex flex-nowrap items-center gap-2 ${isShortLandscape ? 'py-0.5' : 'pb-1.5'}`}
          >
            <Button
              type="button"
              disabled={editor.busy}
              onClick={() => void handleExit()}
              aria-label={`Back to ${editor.patient.name}`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--teal)] disabled:opacity-50"
            >
              ←
            </Button>

            <div className="flex min-w-0 shrink items-baseline gap-1.5">
              <h1 className="font-display max-w-[170px] truncate text-sm font-semibold text-[var(--ink)]">
                {editor.patient.name}
              </h1>
              {desktopMeta && !isShortLandscape && (
                <span className="font-num shrink-0 text-xs tabular-nums text-[var(--muted)]">
                  {desktopMeta}
                </span>
              )}
            </div>

            <span className="shrink-0 rounded-full bg-[var(--paper)] px-2 py-0.5 text-hint font-medium text-[var(--muted)]">
              {assessmentTypeDesktop}
            </span>

            {editor.status === 'completed' && (
              <span
                data-testid="assessment-status-chip"
                className={`shrink-0 rounded-full px-2 py-0.5 text-hint font-semibold ${
                  editor.reopened
                    ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]'
                    : 'bg-[var(--moss-light)] text-[var(--moss-strong)]'
                }`}
              >
                {editor.reopened ? 'Completed · editing' : 'Completed'}
              </span>
            )}

            {focusChipEl}

            {/* Quiet read-only medical safety pill (no Precaution — H1); capped width with full list in title */}
            {alerts.length > 0 && (
              <span
                data-testid="header-safety-alert"
                title={alerts.map((a) => `${a.label}: ${a.text}`).join(' · ')}
                className={`inline-flex max-w-[240px] shrink-0 items-center gap-1 truncate rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  hasRedFlagAlert
                    ? 'border-[var(--rust)]/40 bg-[var(--rust-light)] text-[var(--rust-text)]'
                    : 'border-[var(--amber)]/35 bg-[var(--amber-light)] text-[var(--amber-strong)]'
                }`}
              >
                <span className="truncate">
                  {alerts[0].label}: {alerts[0].text}
                </span>
                {alerts.length > 1 && <span className="shrink-0">· +{alerts.length - 1}</span>}
              </span>
            )}

            <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-2">
              <select
                aria-label="Attending therapist"
                disabled={!editor.canChangeTherapist}
                value={editor.therapistId}
                title={editor.therapistSourceLabel || undefined}
                onChange={(e) => editor.setTherapistId(e.target.value)}
                className={`${assessmentSelectCls} max-w-[144px] xl:max-w-[164px] text-xs ${!editor.therapistId && !editor.readOnly ? '!border-[var(--amber)]' : ''}`}
              >
                {!editor.therapistId && <option value="">Choose therapist…</option>}
                {(editor.therapists ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>

              {!editor.readOnly && saveStatusEl}

              {!editor.readOnly && editor.saveIndicator === 'unsaved' && !editor.error && (
                <Button
                  type="button"
                  disabled={editor.busy}
                  onClick={() => void editor.save(inProgressSaveStatus)}
                  className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-mist)] disabled:opacity-50"
                >
                  Save now
                </Button>
              )}

              <span aria-hidden="true" className="h-5 w-px bg-[var(--border)]" />

              <Button
                type="button"
                data-testid="header-chart-btn"
                aria-pressed={railOpen}
                onClick={() => setRailOpen((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  railOpen
                    ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                }`}
              >
                <span>Body chart</span>
                {chartMarkCount > 0 && (
                  <span
                    data-testid="chart-mark-count"
                    className={`font-num inline-flex min-w-[18px] items-center justify-center rounded-full px-1 text-hint font-bold tabular-nums ${
                      railOpen
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--teal-mist)] text-[var(--teal-strong)]'
                    }`}
                  >
                    {chartMarkCount}
                  </span>
                )}
              </Button>

              {editor.persistedNoteId && editor.canPrintNotes && (
                <Button
                  type="button"
                  disabled={editor.busy}
                  onClick={() => void handlePrint()}
                  className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)] disabled:opacity-50"
                >
                  Print
                </Button>
              )}

              {editor.persistedNoteId && editor.canPrintNotes && (
                <Button
                  type="button"
                  disabled={editor.busy}
                  onClick={() => void handlePatientSummary()}
                  className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)] disabled:opacity-50"
                >
                  Patient summary
                </Button>
              )}

              {printOnBiggerPlan && (
                <button type="button" aria-haspopup="dialog" className={`shrink-0 ${pillSmNeutral}`} onClick={() => setPrintOfferOpen(true)}>
                  Print · {PLAN_TIER_LABELS[minimumTierFor('notePrinting')]}
                </button>
              )}

              {canRemoveFm && (
                <div ref={desktopMenuRef} className="relative shrink-0">
                  <Button
                    type="button"
                    data-testid="desktop-header-menu-btn"
                    aria-label="More options"
                    aria-haspopup="menu"
                    aria-expanded={desktopMenuOpen}
                    onClick={() => setDesktopMenuOpen((v) => !v)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-bold text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]"
                  >
                    ⋯
                  </Button>
                  {desktopMenuOpen && (
                    <div
                      role="menu"
                      data-testid="desktop-header-menu"
                      className="absolute right-0 top-full z-30 mt-1 w-44 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg"
                    >
                      <Button
                        type="button"
                        role="menuitem"
                        onClick={requestRemoveFm}
                        className="flex min-h-9 w-full items-center rounded-lg px-2.5 text-left text-xs font-semibold text-[var(--rust)] hover:bg-[var(--rust-light)]/50"
                      >
                        Remove FM
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {editor.canReopen && (
                <Button
                  type="button"
                  data-testid="header-reopen-btn"
                  disabled={editor.busy}
                  onClick={handleReopen}
                  className="shrink-0 rounded-lg border border-[var(--teal)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-mist)] disabled:opacity-50"
                >
                  Edit
                </Button>
              )}

              {!editor.readOnly && (
                <Button
                  type="button"
                  data-testid="header-complete-btn"
                  data-variant={completeReady ? 'solid' : 'outlined'}
                  disabled={editor.busy}
                  onClick={handleRequestComplete}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${completeToneCls}`}
                >
                  {editor.reopened ? 'Finish editing' : 'Complete'}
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

      {/* Phone & iPad ⋯ menu: Patient ID + Follow-up + Therapist, Expand/Collapse, Print, Save now */}
      {(isPhone || isTablet) && overflowMenuOpen && (
        <div
          className="fixed inset-0 z-40"
          role="dialog"
          aria-modal="true"
          aria-label="Assessment actions"
          data-testid={isPhone ? 'phone-header-menu' : 'tablet-header-menu'}
        >
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => setOverflowMenuOpen(false)}
          />
          <div
            role="menu"
            className="absolute right-3 top-[calc(var(--app-header-h,3.5rem)+3.25rem)] w-[min(19rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl"
          >
            {/* Menu header with Patient ID & Follow-up */}
            <div className="border-b border-[var(--border)] bg-[var(--paper)] px-4 py-3">
              <div className="font-display text-sm font-semibold text-[var(--ink)]">
                {editor.patient.name}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--muted)]">
                {editor.patient.mrno && (
                  <span className="font-num tabular-nums">Patient ID: {editor.patient.mrno}</span>
                )}
                {editor.visitDate && (
                  <span className="font-num tabular-nums">· {formatDateDM(editor.visitDate)}</span>
                )}
              </div>
              <div className="mt-1 text-xs">
                <PatientFollowUpLine
                  patient={editor.patient}
                  label="Follow-up:"
                  emptyText="not set"
                />
              </div>
              {alerts.length > 0 && (
                <div
                  className={`mt-2 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                    hasRedFlagAlert
                      ? 'border-[var(--rust)]/35 bg-[var(--rust-light)] text-[var(--rust-text)]'
                      : 'border-[var(--amber)]/35 bg-[var(--amber-light)] text-[var(--amber-strong)]'
                  }`}
                >
                  {alerts.map((a) => `${a.label}: ${a.text}`).join(' · ')}
                </div>
              )}
            </div>

            {/* Menu items (each >= 44px tall) */}
            <div className="divide-y divide-[var(--border)]/70 p-2">
              <div className="px-2 py-2">
                <label
                  htmlFor="overflow-therapist-select"
                  className="mb-1 block text-hint font-semibold uppercase tracking-wider text-[var(--muted)]"
                >
                  Therapist
                </label>
                <select
                  id="overflow-therapist-select"
                  aria-label="Attending therapist"
                  disabled={!editor.canChangeTherapist}
                  value={editor.therapistId}
                  onChange={(e) => editor.setTherapistId(e.target.value)}
                  className={`${assessmentSelectCls} min-h-11 w-full text-sm ${!editor.therapistId && !editor.readOnly ? '!border-[var(--amber)]' : ''}`}
                >
                  {!editor.therapistId && <option value="">Choose therapist…</option>}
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
                  setOverflowMenuOpen(false);
                  if (allExpanded) collapseAllSections();
                  else expandAllSections();
                }}
                className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
              >
                <span>{allExpanded ? 'Collapse all sections' : 'Expand all sections'}</span>
              </Button>

              {isPhone && (
                <Button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    setRailOpen((v) => !v);
                  }}
                  className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
                >
                  <span>Body chart</span>
                  <span className="text-xs text-[var(--muted)]">
                    {chartMarkCount > 0 ? `${chartMarkCount} marks` : railOpen ? 'Shown' : 'Open'}
                  </span>
                </Button>
              )}

              {editor.persistedNoteId && editor.canPrintNotes ? (
                <Button
                  type="button"
                  role="menuitem"
                  disabled={editor.busy}
                  onClick={() => void handlePrint()}
                  className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)] disabled:opacity-50"
                >
                  Print
                </Button>
              ) : printOnBiggerPlan ? (
                <Button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOverflowMenuOpen(false);
                    setPrintOfferOpen(true);
                  }}
                  className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
                >
                  Print · {PLAN_TIER_LABELS[minimumTierFor('notePrinting')]}
                </Button>
              ) : editor.canPrintNotes ? (
                <Button
                  type="button"
                  role="menuitem"
                  disabled
                  className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--muted)] opacity-50"
                >
                  Print
                </Button>
              ) : null}

              {editor.persistedNoteId && editor.canPrintNotes && (
                <Button
                  type="button"
                  role="menuitem"
                  disabled={editor.busy}
                  onClick={() => void handlePatientSummary()}
                  className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)] disabled:opacity-50"
                >
                  Patient summary
                </Button>
              )}

              {editor.canReopen && (
                <Button
                  type="button"
                  role="menuitem"
                  data-testid="phone-menu-reopen-btn"
                  disabled={editor.busy}
                  onClick={handleReopen}
                  className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-mist)] disabled:opacity-50"
                >
                  Edit
                </Button>
              )}

              <Button
                type="button"
                role="menuitem"
                disabled={editor.busy || editor.readOnly}
                onClick={() => {
                  setOverflowMenuOpen(false);
                  void editor.save(inProgressSaveStatus);
                }}
                className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)] disabled:opacity-50"
              >
                Save now
              </Button>

              {canRemoveFm && (
                <Button
                  type="button"
                  role="menuitem"
                  onClick={requestRemoveFm}
                  className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold text-[var(--rust)] hover:bg-[var(--rust-light)]/50"
                >
                  Remove FM
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmRemoveFm && canRemoveFm && (
        <div
          role="alert"
          data-testid="confirm-remove-fm"
          className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--amber)]/40 bg-[var(--amber-light)] px-3.5 py-2.5 text-xs text-[var(--amber-strong)]"
        >
          <span>
            {fmGradedCount > 0
              ? `Remove FM and its ${fmGradedCount} graded point${fmGradedCount === 1 ? '' : 's'}?`
              : 'Remove FM and what you entered in it?'}
          </span>
          <Button type="button" onClick={removeFmNow} className="font-semibold underline">
            Remove
          </Button>
          <Button type="button" onClick={() => setConfirmRemoveFm(false)} className="underline">
            Keep
          </Button>
        </div>
      )}

      {editor.episodeLinked && (
        <p role="status" data-testid="episode-linked" className="mt-3 text-sm text-[var(--muted)]">
          This note had no treatment episode, so it is now part of the current one.
        </p>
      )}

      {editor.newerCopy && onOpenNewerCopy && (
        <div className="mt-3">
          <NewerCopyBanner
            newer={editor.newerCopy}
            hasChanges={editor.isDirty}
            zone={editor.clinicTimezone ?? undefined}
            onOpen={onOpenNewerCopy}
            onKeepMine={() => editor.keepMine?.()}
          />
        </div>
      )}

      {editor.error && (
        <div className="mt-3">
          <ErrorNote message={editor.error} />
        </div>
      )}

      {editor.saveIndicator === 'failed' && (
        <div
          role="alert"
          data-testid="assessment-sync-failed-banner"
          className="mt-3 rounded-xl border border-[var(--rust)] bg-[var(--rust-light)] px-3.5 py-2.5 text-xs text-[var(--rust-text)]"
        >
          <span className="font-semibold">Not synced — your changes are only on this device.</span>
          {editor.syncError && <span className="ml-1">{editor.syncError}</span>}
        </div>
      )}

      {justCompleted && editor.status === 'completed' && !editor.reopened && (
        <div ref={bannerWrapRef}>
          <AssessmentCompletedBanner
            patientId={patientId}
            noteId={editor.persistedNoteId}
            backTo={backTo}
            completeVisitAppointment={
              editor.canCollectPayment ? (editor.unvisitedAppointment ?? null) : null
            }
            showHomeProgram={Boolean(editor.canUseExercises)}
            canPrint={editor.canPrintNotes}
            onDismiss={() => setJustCompleted(false)}
          />
        </div>
      )}

      {editor.reopened && (
        <div
          role="status"
          data-testid="assessment-reopened-bar"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--amber)]/40 bg-[var(--amber-light)] px-3.5 py-2.5 text-xs text-[var(--ink)]"
        >
          <span>Editing a completed note. Changes save as you go.</span>
          <Button
            type="button"
            data-testid="reopened-finish-btn"
            disabled={editor.busy}
            onClick={handleRequestComplete}
            className="shrink-0 rounded-lg bg-[var(--teal)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--teal-strong)] disabled:opacity-50"
          >
            Finish editing
          </Button>
        </div>
      )}

      {editor.readOnlyBanner && (
        <div
          role="status"
          data-testid="assessment-readonly-banner"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs text-[var(--ink)]"
        >
          <span>{editor.readOnlyBanner}</span>
          {editor.canStartOwnDraft && (
            <Button
              type="button"
              onClick={() => void editor.startOwnDraft()}
              className="rounded-lg bg-[var(--teal)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--teal-strong)]"
            >
              Start my own assessment
            </Button>
          )}
        </div>
      )}

      {/* 2-zone shell: Center continuous sheet · Right collapsible rail */}
      <div className="flex items-start gap-3.5 pt-4 xl:gap-5">
        {/* Center canvas */}
        <main data-number-nav-root="1" onKeyDown={handleNumberEnterNav} className="min-w-0 flex-1">
          {/* One card per section (owner, 2026-11-27) — accordion by default, or all expanded/collapsed.
              No overflow clipping here: it would stop the open section's header from pinning. */}
          <ContextCard
            payload={editor.payload}
            patient={editor.patient}
            previous={editor.previous ?? null}
            onChange={editor.updatePayload}
            readOnly={editor.readOnly}
            onAttachPathway={() => setPathwaySheetOpen(true)}
          />
          <QuickViewContext.Provider value={quick}>
          <ConditionCard
            payload={editor.payload}
            onChange={editor.updatePayload}
            readOnly={editor.readOnly}
            onOpenLimits={() => jumpTo('safety')}
            onAttachPathway={() => setPathwaySheetOpen(true)}
            episode={editor.episodeBatteryNotes}
            today={editor.fmVisitDate}
            by={editor.therapists?.find((t) => t.id === editor.therapistId)?.name ?? 'Therapist'}
            onOpenReport={editor.persistedNoteId && editor.readOnly ? () => void navigate({
              to: '/patients/$patientId/notes/$noteId/acl-report',
              params: { patientId, noteId: editor.persistedNoteId! },
              search: backTo ? { from: backTo } : {},
            }) : undefined}
            followUpOn={editor.patient?.followUpOn ?? null}
            onSuggestFollowUp={(s) => setFollowUpSuggestion(s)}
            ageYears={patientAge(editor.patient, editor.fmVisitDate)}
          />
          </QuickViewContext.Provider>
          {patientId && followUpSuggestion && (
            <FollowUpDialog
              open
              patientId={patientId}
              defaultTherapistId={editor.therapistId}
              initial={followUpSuggestion}
              onClose={() => setFollowUpSuggestion(null)}
            />
          )}
          <AttachPathwaySheet
            open={pathwaySheetOpen}
            payload={editor.payload}
            patient={editor.patient}
            today={editor.fmVisitDate}
            onClose={() => setPathwaySheetOpen(false)}
            onConfirm={(record, outsideRows) => {
              editor.updatePayload((prev) => ({
                ...prev,
                pathway: record,
                chiefComplaint: complaintWithSurgery(prev.chiefComplaint, record, editor.fmVisitDate, prev.pathway),
                // Outside results (join mid-rehab) are external test rows; the Battery never shows or edits them.
                ...(outsideRows?.length ? { objective: { ...prev.objective, tests: [...(prev.objective.tests ?? []), ...outsideRows] } } : {}),
              }));
              setPathwaySheetOpen(false);
            }}
          />
          {editor.canSetAssessmentDate && editor.setAssessmentDate && (
            <AssessmentDateLine date={editor.fmVisitDate} today={editor.today} onChange={editor.setAssessmentDate} />
          )}
          {editor.previous && !baselineDismissed && (
            <AssessmentBaselineBar
              previous={editor.previous}
              previousDate={editor.previousDate ?? null}
              onDismiss={() => setBaselineDismissed(true)}
            />
          )}
          {!hasFm && !editor.readOnly && !editor.fmLocked && (
            <div data-testid="fm-add-bar" className="mb-2.5 flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                onClick={() => {
                  setFmAdded(true);
                  if (editor.payload.fmDismissed) {
                    editor.updatePayload((prev) => {
                      const { fmDismissed: _dismissed, ...rest } = prev;
                      void _dismissed;
                      return rest;
                    });
                  }
                  switchEditorView('fm');
                }}
                title="Fascial Manipulation: segments, palpation grid and sequence"
                className="inline-flex min-h-8 items-center rounded-full border border-dashed border-[var(--teal)] px-3 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
              >
                + FM
              </Button>
              {complaintSegments >= 2 && (
                <span className="text-xs text-[var(--muted)]">
                  suggested — the complaint spans {complaintSegments} segments
                </span>
              )}
            </div>
          )}
          {inFm && (
            <FmWorkspace
              payload={editor.payload}
              onChange={editor.updatePayload}
              readOnly={editor.readOnly}
              density={isPhone ? 'phone' : isTablet ? 'tablet' : 'desktop'}
              earlier={editor.earlierFmVisits}
              visitDate={editor.fmVisitDate}
              visitKind="assessment"
            />
          )}
          <QuickViewContext.Provider value={quick}>
          <div
            hidden={inFm}
            className={inFm ? 'hidden' : 'flex flex-col gap-2.5'}
          >
            {/* 1. Chief complaint */}
            <SectionShell
              id="sec-chiefComplaint"
              number={1}
              title="Chief complaint"
              folded={!openSections.has('chiefComplaint')}
              summary={summaries.chiefComplaint}
              secondarySummary={summaries.secondary}
              emptyText={editor.readOnly ? 'Not recorded' : 'Tap to record the presenting problem and region'}
              onToggleFold={() => toggleSection('chiefComplaint')}
              nextLabel={!editor.readOnly ? 'History' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('history') : undefined}
            >
              <ChiefComplaintSection
                athlete={editor.patient.athleteProfile ? athleteLine(editor.patient.athleteProfile) : undefined}
                payload={editor.payload}
                previous={editor.previous ?? null}
                intakeCondition={editor.patient.primaryCondition}
                today={editor.today ?? editor.visitDate ?? undefined}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
              <AthleteBlock
                payload={editor.payload}
                patient={editor.patient}
                previous={editor.previous ?? null}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
                today={editor.fmVisitDate}
              />
            </SectionShell>

            {/* 2. History */}
            <SectionShell
              id="sec-history"
              number={2}
              title="History"
              folded={!openSections.has('history')}
              summary={summaries.history}
              emptyText={editor.readOnly ? 'Not recorded' : 'Tap to add history — or mark No relevant history'}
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
              emptyText={editor.readOnly ? 'Not recorded' : 'Tap to screen red flags and precautions'}
              headerState={headerState}
              onToggleFold={() => toggleSection('safety')}
              nextLabel={!editor.readOnly ? 'Objective' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('objective') : undefined}
            >
              <SafetySection
                payload={editor.payload}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
                patientSex={editor.patient.sex}
                last={editor.lastSafety}
                previous={editor.previous ?? null}
                today={editor.fmVisitDate}
                consentDefaults={{ on: editor.fmVisitDate, today: editor.today, by: editor.myName }}
              />
            </SectionShell>

            {/* 4. Objective */}
            <SectionShell
              id="sec-objective"
              number={4}
              title="Objective"
              folded={!openSections.has('objective')}
              summary={summaries.objective}
              emptyText={editor.readOnly ? 'Not recorded' : 'Tap to record examination findings'}
              onToggleFold={() => toggleSection('objective')}
              nextLabel={!editor.readOnly ? 'Clinical impression' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('impression') : undefined}
            >
              <ObjectiveSection
                payload={editor.payload}
                patient={editor.patient}
                episode={editor.episodeBatteryNotes}
                today={editor.fmVisitDate}
                onSaveShankLength={saveShankLength}
                shankSaveError={shankSaveError}
                previous={editor.previous ?? null}
                previousDate={editor.previousDate ?? null}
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
              emptyText={editor.readOnly ? 'Not recorded' : 'Tap to record working impression'}
              onToggleFold={() => toggleSection('impression')}
              nextLabel={!editor.readOnly ? 'Intervention' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('intervention') : undefined}
            >
              <ImpressionSection
                payload={editor.payload}
                previous={editor.previous ?? null}
                previousDate={editor.previousDate ?? null}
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
              emptyText={editor.readOnly ? 'Not recorded' : 'Tap to record treatment and dosage'}
              onToggleFold={() => toggleSection('intervention')}
              nextLabel={!editor.readOnly ? 'Plan & goals' : undefined}
              onNext={!editor.readOnly ? () => goToNextSection('plan') : undefined}
            >
              <InterventionSection
                payload={editor.payload}
                previous={editor.previous ?? null}
                usual={editor.usual ?? null}
                patientId={patientId}
                visitDate={editor.visitDate ?? null}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
                onOpenSafety={() => jumpTo('safety')}
              />
            </SectionShell>

            {/* 7. Plan & goals */}
            <SectionShell
              id="sec-plan"
              number={7}
              title="Plan & goals"
              folded={!openSections.has('plan')}
              summary={summaries.plan}
              emptyText={editor.readOnly ? 'Not recorded' : 'Tap to set goals and follow-up plan'}
              onToggleFold={() => toggleSection('plan')}
            >
              <PlanSection
                payload={editor.payload}
                previous={editor.previous ?? null}
                visitDate={editor.visitDate ?? null}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>
          </div>
          </QuickViewContext.Provider>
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
            editor.updatePayload((prev) => {
              const area = areaForRegion(region);
              // The complaint's areas decide the region: swap the main area (other answers are kept).
              const cc = area
                ? withPrimaryAreas(prev.chiefComplaint, [area])
                : { ...prev.chiefComplaint, anatomicalRegion: region };
              return { ...prev, chiefComplaint: { ...cc, ...(side ? { side } : {}) } };
            })
          }
          onAddSecondary={(region, side) =>
            editor.updatePayload((prev) => {
              const area = areaForRegion(region);
              const base = area
                ? secondaryFromArea(
                    `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    area
                  )
                : { id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, region };
              return {
                ...prev,
                chiefComplaint: {
                  ...prev.chiefComplaint,
                  secondaryComplaints: [
                    ...(prev.chiefComplaint.secondaryComplaints ?? []),
                    { ...base, ...(side ? { side } : {}) },
                  ],
                },
              };
            })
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
                (m) => m.segment !== mark.segment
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
                }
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
          <div className="min-w-0 flex-1 truncate">{saveStatusEl}</div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              data-testid="phone-bottom-chart-btn"
              aria-pressed={railOpen}
              onClick={() => setRailOpen((v) => !v)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                railOpen
                  ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="8" cy="3" r="1.5" />
                <path d="M5 7h6M8 5.5v4.5M6.5 14l1.5-4 1.5 4" />
              </svg>
              <span>Chart</span>
              {chartMarkCount > 0 && (
                <span
                  data-testid="chart-mark-count"
                  className="font-num inline-flex min-w-[18px] items-center justify-center rounded-full bg-[var(--teal-mist)] px-1 text-hint font-bold tabular-nums text-[var(--teal-strong)]"
                >
                  {chartMarkCount}
                </span>
              )}
            </Button>
            {editor.canReopen ? (
              <Button
                type="button"
                data-testid="phone-bottom-reopen-btn"
                disabled={editor.busy}
                onClick={handleReopen}
                className="min-h-11 rounded-lg border border-[var(--teal)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-mist)] disabled:opacity-50"
              >
                Edit
              </Button>
            ) : editor.readOnly ? (
              <span className="inline-flex min-h-11 items-center rounded-full bg-[var(--moss-light)] px-4 text-xs font-semibold text-[var(--moss-strong)]">
                Completed
              </span>
            ) : (
              <Button
                type="button"
                data-testid="phone-bottom-complete-btn"
                data-variant={completeReady ? 'solid' : 'outlined'}
                disabled={editor.busy}
                onClick={handleRequestComplete}
                className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-50 ${completeToneCls}`}
              >
                {editor.reopened ? 'Finish editing' : 'Complete'}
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
      <PlanSheet ask={{ feature: 'notePrinting' }} open={printOfferOpen} onClose={() => setPrintOfferOpen(false)} />
    </div>
  );
}
