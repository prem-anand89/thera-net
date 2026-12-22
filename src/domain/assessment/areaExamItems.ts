/**
 * Exam items tagged by complaint area (complaint-areas plan rev 2, step 4). Within one region, the items for the
 * areas the complaint names are offered first and the rest sit behind "+ More". An item with no tag suits every
 * area of its region (e.g. FABER loads both the hip and the SIJ).
 */
import { cleanAreas, COMPLAINT_AREAS } from './complaintAreas';
import type { ComplaintAreaKey } from './payload';

const ANKLE: readonly ComplaintAreaKey[] = ['ankle', 'lowerLeg'];
const FOOT: readonly ComplaintAreaKey[] = ['foot', 'heel'];
const GH: readonly ComplaintAreaKey[] = ['shoulder', 'upperArm'];
const SCAP: readonly ComplaintAreaKey[] = ['scapula'];
const HIP: readonly ComplaintAreaKey[] = ['hip', 'groin', 'buttock', 'thigh'];
const SIJ: readonly ComplaintAreaKey[] = ['sij', 'pelvis'];
const WRIST: readonly ComplaintAreaKey[] = ['wrist'];

/** Item name → the areas it belongs to. Untagged items suit the whole region. */
export const EXAM_ITEM_AREAS: Readonly<Record<string, readonly ComplaintAreaKey[]>> = {
  // Ankle / Foot — special tests, joint mobility, muscle length, deformity
  'Anterior drawer': ANKLE, // the knee's Anterior drawer is untagged there: Knee has one area
  'Talar tilt': ANKLE,
  'Thompson test': ANKLE,
  'Windlass test': FOOT,
  Talocrural: ANKLE,
  Subtalar: ANKLE,
  Midtarsal: FOOT,
  'Gastrocnemius / soleus': ANKLE,
  'Plantar fascia (Windlass)': FOOT,
  'Pes planus (flat foot)': FOOT,
  'Pes cavus (high arch)': FOOT,
  'Hallux valgus': FOOT,
  // Shoulder
  "Neer's": GH,
  'Hawkins-Kennedy': GH,
  "Empty can (Jobe's)": GH,
  Apprehension: GH,
  Relocation: GH,
  'ER lag': GH,
  'Drop arm': GH,
  'Belly press': GH,
  'Lift-off': GH,
  'Scapular Assistance (SAT)': SCAP,
  'Scapular Retraction (SRT)': SCAP,
  Glenohumeral: GH,
  Acromioclavicular: GH,
  Sternoclavicular: GH,
  Scapulothoracic: SCAP,
  'Pectoralis minor': SCAP,
  'Pectoralis minor (table-to-acromion distance)': SCAP,
  'Posterior capsule (cross-body adduction)': GH,
  'Scapular winging': SCAP,
  Protracted: SCAP,
  Elevated: SCAP,
  'Sulcus sign': GH,
  // Hip / pelvis
  'Scour test': HIP,
  FADIR: HIP,
  Trendelenburg: HIP,
  'SIJ distraction': SIJ,
  'Thigh thrust': SIJ,
  'SIJ compression': SIJ,
  'Sacral thrust': SIJ,
  "Gaenslen's": SIJ,
  'Hip joint (femoroacetabular)': HIP,
  // Wrist / Hand
  "Phalen's": WRIST,
  "Tinel's (wrist)": WRIST,
  "Finkelstein's": WRIST,
};

/** Item name → the problems it belongs to (general metadata rule; extended in Part 4). Untagged items suit all problems. */
export const EXAM_ITEM_PROBLEMS: Readonly<Record<string, readonly string[]>> = {
  'Cervical Flexion–Rotation Test': ['Headache'],
  'C0-C1 (Occiput)': ['Headache'],
  Suboccipitals: ['Headache'],
  'Cranial Nerves (Screen)': ['Headache', 'Facial palsy', 'Facial pain / TN', 'Dizziness / vertigo'],
  'TMJ Click/Crepitus (Palpation)': ['Jaw (TMJ)'],
  'TMJ Bilateral': ['Jaw (TMJ)'],
  Masseter: ['Jaw (TMJ)'],
  Temporalis: ['Jaw (TMJ)'],
  'Dix-Hallpike': ['Dizziness / vertigo'],
  'Facial asymmetry': ['Facial palsy'],
};

export interface ExamItemFilterContext {
  region: string;
  areas?: readonly unknown[];
  problems?: readonly string[];
  /** Item names that already have a recorded result; these are never hidden behind More. */
  recorded?: readonly string[];
}

/**
 * General exam-item filter (C2): splits a region's items into `first` (matching active areas and problems,
 * untagged items, plus any item that already holds recorded data) and `more` (the rest).
 */
export function splitExamItems(
  items: readonly string[],
  ctx: ExamItemFilterContext,
): { first: string[]; more: string[] } {
  const inRegion = cleanAreas(ctx.areas).filter((a) => COMPLAINT_AREAS[a].region === ctx.region);
  const activeProblems = (ctx.problems ?? []).filter(Boolean);
  const recordedSet = new Set(ctx.recorded ?? []);
  if (!inRegion.length && !activeProblems.length) return { first: [...items], more: [] };
  const first: string[] = [];
  const more: string[] = [];
  for (const item of items) {
    if (recordedSet.has(item)) {
      first.push(item);
      continue;
    }
    const areaTags = ctx.region === 'Knee' ? undefined : EXAM_ITEM_AREAS[item];
    const problemTags = EXAM_ITEM_PROBLEMS[item];
    const areaOk = !inRegion.length || !areaTags || areaTags.some((t) => inRegion.includes(t));
    const problemOk =
      !activeProblems.length || !problemTags || problemTags.some((p) => activeProblems.includes(p));
    if (areaOk && problemOk) first.push(item);
    else more.push(item);
  }
  return { first, more };
}

/**
 * Splits a region's items for a complaint: `first` = items for the complaint's areas in that region (plus
 * untagged ones), `more` = the rest. With no area of the complaint in the region, everything is `first`.
 */
export function splitByArea(
  items: readonly string[],
  region: string,
  areas: readonly unknown[] | undefined,
): { first: string[]; more: string[] } {
  return splitExamItems(items, { region, areas });
}

/** Short lists (joint mobility, muscle length, deformity chips): matching items first, the rest after. */
export function orderByArea(
  items: readonly string[],
  region: string,
  areas: readonly unknown[] | undefined,
  problems?: readonly string[],
  recorded?: readonly string[],
): string[] {
  const { first, more } = splitExamItems(items, { region, areas, problems, recorded });
  return [...first, ...more];
}
