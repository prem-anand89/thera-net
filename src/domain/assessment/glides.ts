/**
 * Glide direction in joint mobility. The direction is part of the row's name ("Glenohumeral, posterior glide"), so each
 * direction has its own grade per side and older notes read as they did.
 */
const PA = ['central PA', 'unilateral PA'] as const;
const glide = (...d: string[]) => d.map((x) => `${x} glide`);

export const GLIDES_BY_JOINT: Readonly<Record<string, readonly string[]>> = {
  'TMJ Bilateral': ['distraction', ...glide('anterior', 'medial', 'lateral')],
  'Mid-cervical facets': [...PA, ...glide('side')],
  'Cervicothoracic junction': PA,
  'Costovertebral joints': ['unilateral PA'],
  'Thoracic facets': PA,
  'Lumbar facets': PA,
  'Sacroiliac joint': ['anterior rotation', 'posterior rotation'],
  Glenohumeral: [...glide('posterior', 'inferior', 'anterior'), 'distraction'],
  Acromioclavicular: glide('anterior', 'posterior'),
  Sternoclavicular: glide('anterior', 'posterior', 'superior', 'inferior'),
  Scapulothoracic: [...glide('superior', 'inferior', 'medial', 'lateral'), 'distraction'],
  Radiohumeral: [...glide('anterior', 'posterior'), 'distraction'],
  'Proximal radioulnar': glide('anterior', 'posterior'),
  Radiocarpal: [...glide('dorsal', 'volar', 'radial', 'ulnar'), 'distraction'],
  Intercarpal: glide('dorsal', 'volar'),
  '1st CMC': [...glide('dorsal', 'volar', 'radial', 'ulnar'), 'distraction'],
  'Hip joint (femoroacetabular)': [...glide('posterior', 'inferior', 'anterior', 'lateral'), 'distraction'],
  Tibiofemoral: [...glide('anterior', 'posterior', 'medial', 'lateral'), 'distraction'],
  Patellofemoral: glide('superior', 'inferior', 'medial', 'lateral'),
  Talocrural: [...glide('posterior', 'anterior'), 'distraction'],
  Subtalar: [...glide('medial', 'lateral'), 'distraction'],
  Midtarsal: glide('dorsal', 'plantar'),
};

export const withGlide = (joint: string, direction: string): string => `${joint}, ${direction}`;

/** The joint of a row, without its direction. A name typed by hand is left as it is. */
export function glideJoint(name: string): string {
  const at = name.lastIndexOf(', ');
  const joint = at > 0 ? name.slice(0, at) : '';
  return GLIDES_BY_JOINT[joint]?.includes(name.slice(at + 2)) ? joint : name;
}
