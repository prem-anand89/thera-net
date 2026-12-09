/** A full primary ACLR episode (right knee, surgery 2026-01-12), pre-op to clearance. */
import type { NoteLike } from '../readMeasure';
import { PRE_OP_NOTE, enduranceRows, landing, note, row } from './aclEpisode';

const rom = (extDeficitCm: number, flexR: number, flexL: number) => ({
  rom: [
    { movement: 'Knee prone hang', side: 'R', passive: extDeficitCm, unit: 'cm' },
    { movement: 'Knee prone hang', side: 'L', passive: 0, unit: 'cm' },
    { region: 'Knee', movement: 'Flexion', side: 'R', passive: flexR, unit: 'deg' },
    { region: 'Knee', movement: 'Flexion', side: 'L', passive: flexL, unit: 'deg' },
  ],
});

export const squat = (r: string) => [
  { name: 'Single-leg squat', side: 'R', value: r },
  { name: 'Single-leg squat', side: 'L', value: 'Good' },
];

export const P1 = note('n-p1', '2026-01-26', {
  objective: { ...rom(1, 125, 150), swellingIncision: { sweepTest: 'Trace' }, tests: [row('knee.quadlag', [0], [0])] },
});

export const P2 = note('n-p2', '2026-04-06', {
  objective: {
    ...rom(0.5, 140, 148), swellingIncision: { sweepTest: '0' }, functionalScreen: squat('Good'),
    tests: enduranceRows(88, 100),
  },
});

export const P3A = note('n-p3a', '2026-06-15', {
  objective: {
    ...rom(0.5, 145, 150), swellingIncision: { sweepTest: '0' }, functionalScreen: squat('Good'),
    tests: [
      ...enduranceRows(90, 100),
      row('strength.quad', [255], [340], { tool: 'hhd', unit: 'N', position: 'seated 90' }),
      row('acl.hop.single', [170], [200], landing('good')),
      row('acl.hop.triple', [520], [600], landing('good')),
    ],
  },
});

export const P3B = note('n-p3b', '2026-07-20', {
  objective: {
    ...rom(0.5, 148, 150), swellingIncision: { sweepTest: 'Trace' }, functionalScreen: squat('Good'),
    tests: [
      ...enduranceRows(95, 100),
      row('strength.quad', [285], [340], { tool: 'hhd', unit: 'N', position: 'seated 90' }),
      row('acl.hop.single', [186, 188, 184], [200, 201, 199], landing('good')),
      row('acl.hop.triple', [560, 562, 558], [600, 602, 598], landing('good')),
    ],
  },
});

/** Session 1 of RTS testing, ~9 months. */
export const RTS1 = note('n-rts1', '2026-10-20', {
  outcomes: [{ id: 'tsk11', score: 15 }, { id: 'acl-rsi', score: 80 }],
  objective: {
    tests: [
      row('strength.quad', [320], [340], { tool: 'hhd', unit: 'N', position: 'seated 90' }),
      row('strength.hamstring', [190], [200], { tool: 'hhd', unit: 'N', position: 'prone' }),
      row('acl.hop.single', [190, 190, 190], [200, 200, 200], landing('good')),
      row('acl.hop.triple', [570], [600], landing('good')),
    ],
  },
});

/** Session 2, four days later: two sport fitness tests, then fatigued hops. */
export const RTS2 = note('n-rts2', '2026-10-24', {
  objective: {
    tests: [
      row('fitness.shuttle', undefined, undefined, { value: 11.2, grade: 'pass' }),
      row('speed.505', undefined, undefined, { value: 2.6, grade: 'pass' }),
      row('acl.hop.single', [183], [200], { fatigued: true, fatigueProtocol: 'post_fitness_test', ...landing('good') }),
      row('acl.hop.triple', [550], [600], { fatigued: true, fatigueProtocol: 'post_fitness_test', ...landing('good') }),
    ],
  },
});

export const FULL_EPISODE: NoteLike[] = [PRE_OP_NOTE, P1, P2, P3A, P3B, RTS1, RTS2];
