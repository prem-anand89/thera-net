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

/**
 * Splits a region's items for a complaint: `first` = items for the complaint's areas in that region (plus
 * untagged ones), `more` = the rest. With no area of the complaint in the region, everything is `first`.
 */
export function splitByArea(
  items: readonly string[],
  region: string,
  areas: readonly unknown[] | undefined,
): { first: string[]; more: string[] } {
  const inRegion = cleanAreas(areas).filter((a) => COMPLAINT_AREAS[a].region === region);
  if (!inRegion.length) return { first: [...items], more: [] };
  const first: string[] = [];
  const more: string[] = [];
  for (const item of items) {
    const tags = region === 'Knee' ? undefined : EXAM_ITEM_AREAS[item];
    if (!tags || tags.some((t) => inRegion.includes(t))) first.push(item);
    else more.push(item);
  }
  return { first, more };
}

/** Short lists (joint mobility, muscle length, deformity chips): the area's items first, the rest after. */
export function orderByArea(items: readonly string[], region: string, areas: readonly unknown[] | undefined): string[] {
  const { first, more } = splitByArea(items, region, areas);
  return [...first, ...more];
}
