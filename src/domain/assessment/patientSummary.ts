// The Visit Summary handed to the patient after an assessment: plain words, no scores, no codes.
// Pure: builds blocks from the saved assessment plus the therapist's saved edits. Nothing here reads a database,
// and nothing in the clinical record changes when a block is reworded or hidden.
import { formatDateDMY } from '@/domain/fiscalYear';
import { listThumbKey, type Exercise } from '@/domain/hep';
import { normalizeExerciseName } from './exerciseName';
import { homeExercises } from './homeExercises';
import type { AssessmentPayloadV14, HepLineV14 } from './payload';

export const SUMMARY_BLOCK_KEYS = ['findings', 'goals', 'exercises', 'dos', 'donts', 'plan', 'contact'] as const;
export type SummaryBlockKey = (typeof SUMMARY_BLOCK_KEYS)[number];

/** Headings on the page. Do's and Don'ts share one heading, so `dos` and `donts` carry their own small label. */
export const SUMMARY_HEADINGS: Record<SummaryBlockKey, string> = {
  findings: 'Findings',
  goals: 'Goals',
  exercises: 'Exercises',
  dos: "Do's and Don'ts",
  donts: "Do's and Don'ts",
  plan: 'Treatment Plan',
  contact: 'When to Contact the Clinic',
};

export const SUMMARY_TITLE = 'Visit Summary';
export const SUMMARY_FOOTER =
  "This sheet summarises today's visit. It does not replace advice from your therapist or doctor.";
export const EXERCISES_IN_PROGRAM_TEXT = 'The home exercises, with steps, are on the home program sheet that follows.';
export const DEFAULT_CONTACT_TEXT =
  'Contact the clinic promptly if pain suddenly increases, if you notice new numbness or weakness, fever or chest pain, or if you have any concern.';

/** What the therapist changed, kept on the note in `consultation_notes.patient_summary`. */
export interface PatientSummaryEdits {
  blocks?: Partial<Record<SummaryBlockKey, { text?: string; hidden?: boolean }>>;
  /** Exercise names the therapist removed from this handout. */
  excludeExercises?: string[];
  /** Show the next-visit memo to the patient. Off unless ticked. */
  showMemo?: boolean;
}

/** The part of a library exercise the summary needs. */
export type SummaryLibraryExercise = Pick<
  Exercise,
  'id' | 'title' | 'otherNames' | 'mediaType' | 'mediaKeys' | 'mediaCaptions' | 'thumbKey'
>;

export interface SummaryExercise {
  name: string;
  /** "3 × 10, hold 5 s, twice a day"; empty when nothing was recorded. */
  detail: string;
  note?: string;
  libraryId?: string;
  /** Storage key of the one picture to show, when the exercise is in the library and has one. */
  pictureKey?: string;
}

export interface SummaryBlock {
  key: SummaryBlockKey;
  heading: string;
  /** Short line items (goals, do's, don'ts, plan lines), or one paragraph (findings, contact). */
  lines: string[];
  exercises?: SummaryExercise[];
  /** True when the therapist replaced the default text. */
  edited: boolean;
}

export interface PatientSummary {
  title: string;
  /** Blocks that have content and are not hidden, in page order. */
  blocks: SummaryBlock[];
  /** Every block with its default content, for the edit screen (including empty and hidden ones). */
  all: SummaryBlock[];
  footer: string;
}

export interface SummaryClinic {
  phone?: string | null;
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

const splitLines = (s: string | null | undefined): string[] =>
  (s ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

export { normalizeExerciseName };
/**
 * The library exercise for a line of the assessment. An id on the line wins (exact); otherwise the typed name must
 * equal a library title or one of its other names. Nothing close-but-different matches, so a wrong picture is never shown.
 */
export function matchLibraryExercise<T extends SummaryLibraryExercise>(
  line: Pick<HepLineV14, 'name'> & { exerciseId?: string },
  library: readonly T[],
): T | null {
  if (line.exerciseId) {
    const byId = library.find((e) => e.id === line.exerciseId);
    if (byId) return byId;
  }
  const want = normalizeExerciseName(line.name ?? '');
  if (!want) return null;
  return (
    library.find(
      (e) => normalizeExerciseName(e.title) === want || (e.otherNames ?? []).some((n) => normalizeExerciseName(n) === want),
    ) ?? null
  );
}

/** One picture for the page, whatever the library's "hide pictures in lists" setting says. */
export function summaryPictureKey(ex: SummaryLibraryExercise): string | null {
  return listThumbKey({ mediaType: ex.mediaType, mediaKeys: ex.mediaKeys, mediaCaptions: ex.mediaCaptions, thumbKey: ex.thumbKey });
}

const FREQUENCY_WORDS: Record<NonNullable<HepLineV14['frequency']>, string> = {
  Daily: 'daily',
  '2x/day': 'twice a day',
  EOD: 'every other day',
  PRN: 'as needed',
};

export function exerciseDetail(line: HepLineV14): string {
  const parts: string[] = [];
  if (line.sets && line.reps) parts.push(`${line.sets} × ${line.reps}`);
  else if (line.reps) parts.push(`${line.reps} repetitions`);
  else if (line.sets) parts.push(`${line.sets} sets`);
  if (line.hold) parts.push(`hold ${line.hold} s`);
  if (clean(line.load)) parts.push(clean(line.load));
  if (line.frequency) parts.push(FREQUENCY_WORDS[line.frequency]);
  return parts.join(', ');
}

const isIsoDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}/.test(s);

function planLines(payload: AssessmentPayloadV14, showMemo: boolean): string[] {
  const p = payload.plan ?? {};
  const out: string[] = [];
  if (p.frequencyPerWeek && p.durationWeeks) {
    out.push(
      `${p.frequencyPerWeek} visit${p.frequencyPerWeek === 1 ? '' : 's'} a week for ${p.durationWeeks} week${p.durationWeeks === 1 ? '' : 's'}`,
    );
  } else if (p.frequencyPerWeek) {
    out.push(`${p.frequencyPerWeek} visit${p.frequencyPerWeek === 1 ? '' : 's'} a week`);
  } else if (p.durationWeeks) {
    out.push(`Treatment for about ${p.durationWeeks} week${p.durationWeeks === 1 ? '' : 's'}`);
  }
  if (isIsoDate(p.nextReview)) out.push(`Next review: ${formatDateDMY(p.nextReview)}`);
  const memo = clean(p.nextVisitMemo);
  if (showMemo && memo) out.push(`Next visit: ${memo}`);
  return out;
}

function goalLines(payload: AssessmentPayloadV14): string[] {
  const goals = (payload.plan?.goals ?? []).filter((g) => clean(g.description) && g.status !== 'Discontinued' && g.status !== 'Met');
  const ordered = [...goals.filter((g) => g.term === 'Short-term'), ...goals.filter((g) => g.term !== 'Short-term')];
  return ordered.map((g) => {
    const by = isIsoDate(g.targetDate) ? ` (by ${formatDateDMY(g.targetDate)})` : '';
    return `${clean(g.description)}${by}`;
  });
}

/**
 * Build the page. `library` is the clinic's exercise list; leave it empty (or offline) and every exercise prints as
 * text. `edits` is what the therapist saved on the note.
 */
export function buildPatientSummary(
  payload: AssessmentPayloadV14,
  clinic: SummaryClinic,
  library: readonly SummaryLibraryExercise[] = [],
  edits: PatientSummaryEdits | null | undefined = null,
  /** `exercisesInProgram`: the home program sheet is printed with this summary, so the exercises block is one pointer line instead of a list. */
  opts: { exercisesInProgram?: boolean } = {},
): PatientSummary {
  const e = edits ?? {};
  const blockEdit = (k: SummaryBlockKey) => e.blocks?.[k];

  const defaults: Record<SummaryBlockKey, { lines: string[]; exercises?: SummaryExercise[] }> = {
    findings: { lines: clean(payload.impression?.workingDiagnosis) ? [clean(payload.impression?.workingDiagnosis)] : [] },
    goals: { lines: goalLines(payload) },
    exercises: opts.exercisesInProgram
      ? { lines: homeExercises(payload).some((l) => clean(l.name)) ? [EXERCISES_IN_PROGRAM_TEXT] : [] }
      : {
      lines: [],
      exercises: homeExercises(payload)
        .filter((l) => clean(l.name))
        .filter((l) => !(e.excludeExercises ?? []).includes(clean(l.name)))
        .map((l) => {
          const lib = matchLibraryExercise(l as HepLineV14 & { exerciseId?: string }, library);
          const key = lib ? summaryPictureKey(lib) : null;
          const row: SummaryExercise = { name: clean(l.name), detail: exerciseDetail(l) };
          if (clean(l.cue)) row.note = clean(l.cue);
          if (lib) row.libraryId = lib.id;
          if (key) row.pictureKey = key;
          return row;
        }),
    },
    dos: { lines: (payload.plan?.education ?? []).map(clean).filter(Boolean) },
    donts: {
      lines: [
        ...new Set([
          ...splitLines(payload.treatment?.loadManagement?.restrictions),
          ...splitLines(payload.impression?.precautions),
        ]),
      ],
    },
    plan: { lines: planLines(payload, e.showMemo === true) },
    contact: {
      lines: [
        DEFAULT_CONTACT_TEXT + (clean(clinic.phone) ? ` Clinic phone: ${clean(clinic.phone)}.` : ''),
      ],
    },
  };

  const all: SummaryBlock[] = SUMMARY_BLOCK_KEYS.map((key) => {
    const edit = blockEdit(key);
    const typed = edit?.text;
    const edited = typed !== undefined;
    const d = defaults[key];
    return {
      key,
      heading: SUMMARY_HEADINGS[key],
      lines: edited ? splitLines(typed) : d.lines,
      ...(d.exercises ? { exercises: d.exercises } : {}),
      edited,
    };
  });

  const shown = all.filter((b) => {
    if (blockEdit(b.key)?.hidden) return false;
    return b.lines.length > 0 || (b.exercises?.length ?? 0) > 0;
  });

  return { title: SUMMARY_TITLE, blocks: shown, all, footer: SUMMARY_FOOTER };
}
