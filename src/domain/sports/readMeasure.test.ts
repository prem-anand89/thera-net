import { describe, expect, it } from 'vitest';
import { baselineFrom, lsiOf } from './derive';
import { noteClinicalDate, readBodyWeight, readMeasure, readMeasures } from './readMeasure';
import { landing, note, row, tests } from './__fixtures__/aclEpisode';

describe('readMeasure: existing cards', () => {
  it('reads HHD strength rows with trials, unit and position, and defaults the tool to hhd', () => {
    const n = note('a', '2026-03-01', {
      objective: {
        strength: [
          { muscle: 'Quadriceps', side: 'R', trials: [250, 260, 270], unit: 'N', position: 'Seated 90' },
          { muscle: 'Quadriceps', side: 'L', peak: 340, unit: 'N', position: 'seated 90' },
        ],
      },
    });
    const r = readMeasure(n, 'strength.quad')!;
    expect(r.source).toBe('card');
    expect(r.right).toMatchObject({ value: 260, peak: 270, tool: 'hhd', position: 'seated 90', unit: 'N' });
    expect(r.left!.value).toBe(340);
    expect(r.tool).toBe('hhd');
    expect(r.position).toBe('seated 90');
  });

  it('reads the new strength `tool` field when present', () => {
    const n = note('a', '2026-03-01', {
      objective: { strength: [{ muscle: 'Quadriceps', side: 'R', peak: 100, unit: 'kg', tool: '1RM' }] },
    });
    expect(readMeasure(n, 'strength.quad')!.right!.tool).toBe('1rm');
  });

  it('reads prone hang and knee ROM rows', () => {
    const n = note('a', '2026-03-01', {
      objective: {
        rom: [
          { movement: 'Knee prone hang', side: 'R', passive: 3, unit: 'cm' },
          { movement: 'Knee prone hang', side: 'L', passive: 1, unit: 'cm' },
          { region: 'Knee', movement: 'Flexion', side: 'R', active: 118, passive: 125, unit: 'deg' },
          { region: 'Hip', movement: 'Flexion', side: 'R', passive: 100, unit: 'deg' },
        ],
      },
    });
    expect(readMeasure(n, 'knee.ext.pronehang')!.right!.value).toBe(3);
    expect(readMeasure(n, 'knee.flex.rom')!.right!.value).toBe(125);
  });

  it('reads the knee ROM "Extensor lag" row as quad lag, active value first', () => {
    const n = note('a', '2026-03-01', {
      objective: { rom: [
        { region: 'Knee', movement: 'Extensor lag', side: 'R', active: 10, passive: 0, unit: 'deg' },
        { region: 'Knee', movement: 'Extensor lag', side: 'L', active: 0, unit: 'deg' },
      ] },
    });
    const r = readMeasure(n, 'knee.quadlag')!;
    expect(r.right!.value).toBe(10);
    expect(r.left!.value).toBe(0);
    expect(readMeasure(n, 'knee.ext.rom')).toBeNull();
  });

  it('reads knee strength only: never Quadratus lumborum or another region', () => {
    const n = note('a', '2026-03-01', {
      objective: { strength: [
        { muscle: 'Quadratus lumborum', side: 'R', peak: 90, unit: 'N' },
        { region: 'Hip', muscle: 'Hamstrings', side: 'R', peak: 50, unit: 'N' },
        { region: 'Knee', muscle: 'Hamstrings', side: 'R', peak: 150, unit: 'N' },
      ] },
    });
    expect(readMeasure(n, 'strength.quad')).toBeNull();
    expect(readMeasure(n, 'strength.hamstring')!.right!.value).toBe(150);
  });

  it('reads the effusion sweep test as a rank plus grade', () => {
    const n = note('a', '2026-03-01', { objective: { swellingIncision: { sweepTest: '1+' } } });
    expect(readMeasure(n, 'knee.effusion')).toMatchObject({ value: 2, grade: '1+', source: 'card' });
  });

  it('reads special tests per side and the single-leg squat rating', () => {
    const n = note('a', '2026-03-01', {
      objective: {
        specialTests: [{ test: "Lachman's", side: 'R', result: 'Positive' }],
        functionalScreen: [
          { name: 'Single-leg squat', side: 'R', value: 'Fair', faults: [{ fault: 'Dynamic knee valgus', side: 'R' }] },
          { name: 'Single-leg squat', side: 'L', value: 'Good' },
        ],
      },
    });
    expect(readMeasure(n, 'knee.lachman')!.grades).toEqual({ right: 'Positive' });
    // A graded special test (Lachman's 2+, pivot shift Clunk) reads as its grade; the binary result is the fallback.
    const g = note('g', '2026-03-02', {
      objective: {
        specialTests: [
          { test: "Lachman's", side: 'R', result: 'Positive', grade: '2+' },
          { test: 'Pivot shift', side: 'L', result: 'Positive', grade: 'Clunk' },
        ],
      },
    });
    expect(readMeasure(g, 'knee.lachman')!.grades).toEqual({ right: '2+' });
    expect(readMeasure(g, 'knee.pivotshift')!.grades).toEqual({ left: 'Clunk' });
    const sq = readMeasure(n, 'movement.slsquat')!;
    expect(sq.right!.landing).toEqual({ quality: 'fair', faults: ['knee_collapse'] });
    expect(sq.left!.landing!.quality).toBe('good');
  });

  it('reads outcome questionnaires by loose id', () => {
    const n = note('a', '2026-03-01', { outcomes: [{ id: 'acl-rsi', score: 68 }, { id: 'TSK-11', score: 21 }] });
    expect(readMeasure(n, 'acl.rsi')!.value).toBe(68);
    expect(readMeasure(n, 'tsk11')!.value).toBe(21);
  });
});

describe('readMeasure: battery test rows', () => {
  it('reads trials, landing per leg, pain, tool, who measured', () => {
    const n = note('a', '2026-03-01', tests(
      row('acl.hop.single', [160, 170, 165], [180, 182, 178], {
        tool: 'tape', pain: 2, measuredBy: 'AK', ...landing('fair', 'good'),
      }),
    ));
    const r = readMeasure(n, 'acl.hop.single')!;
    expect(r).toMatchObject({ source: 'test_row', pain: 2, measuredBy: 'AK', tool: 'tape' });
    expect(r.right).toMatchObject({ value: 165, peak: 170 });
    expect(r.right!.landing!.quality).toBe('fair');
  });

  it('keeps fresh and fatigued rows apart', () => {
    const n = note('a', '2026-03-01', tests(
      row('acl.hop.single', [160], [170]),
      row('acl.hop.single', [140], [170], { fatigued: true, fatigueProtocol: 'post_fitness_test' }),
    ));
    expect(readMeasures(n, 'acl.hop.single')).toHaveLength(2);
    expect(readMeasure(n, 'acl.hop.single')!.right!.value).toBe(160);
    expect(readMeasure(n, 'acl.hop.single', { fatigued: true })!.right!.value).toBe(140);
  });

  it('marks an external result with its own date', () => {
    const n = note('a', '2026-03-01', tests(row('acl.hop.single', [150], [170], { source: 'external', date: '2026-02-01' })));
    expect(readMeasure(n, 'acl.hop.single')).toMatchObject({ source: 'external', date: '2026-02-01' });
  });

  it('reads session-note tests from payload.tests', () => {
    const n = note('s', '2026-03-05', { kind: 'session', objective: 'text', tests: [row('knee.quadlag', [5], [0])] }, { noteMode: 'session' });
    expect(readMeasure(n, 'knee.quadlag')!.right!.value).toBe(5);
  });
});

describe('readMeasure: session pins and robustness', () => {
  it('reads pinned measures with optional measureId / right / left', () => {
    const n = note('s', '2026-03-05', {
      kind: 'session', objective: 'x',
      measures: [{ name: 'Quad', measureId: 'strength.quad', unit: 'N', value: '', right: '250', left: 300 }],
    }, { noteMode: 'session' });
    const r = readMeasure(n, 'strength.quad')!;
    expect(r.source).toBe('session_pin');
    expect(r.right!.value).toBe(250);
    expect(r.left!.value).toBe(300);
  });

  it('reads a session entry with string right / left as a single trial per leg (mean equals peak)', () => {
    const n = note('s', '2026-03-05', {
      kind: 'session', objective: 'x',
      measures: [{ name: 'Single hop', measureId: 'acl.hop.single', unit: 'cm', value: '151', right: '151', left: '168' }],
    }, { noteMode: 'session' });
    const r = readMeasure(n, 'acl.hop.single')!;
    expect(r.source).toBe('session_pin');
    expect(r.right).toMatchObject({ value: 151, peak: 151, trials: [151], unit: 'cm' });
    expect(r.left).toMatchObject({ value: 168, peak: 168, trials: [168] });
    expect(r.value).toBeUndefined();
  });

  it('reads a typed figure with a unit, one leg only, and a single-value session test', () => {
    const n = note('s', '2026-03-05', {
      kind: 'session', objective: 'x',
      measures: [
        { name: 'Hop', measureId: 'acl.hop.triple', unit: 'cm', value: '', right: '430 cm' },
        { name: '20 m', measureId: 'speed.sprint20', unit: 's', value: '3.4' },
      ],
    }, { noteMode: 'session' });
    expect(readMeasure(n, 'acl.hop.triple')!.right!.value).toBe(430);
    expect(readMeasure(n, 'acl.hop.triple')!.left).toBeUndefined();
    expect(readMeasure(n, 'speed.sprint20')).toMatchObject({ value: 3.4, source: 'session_pin' });
  });

  it('ignores an empty session entry', () => {
    const n = note('s', '2026-03-05', { kind: 'session', measures: [{ name: 'Hop', measureId: 'acl.hop.single', value: '', right: '', left: '' }] });
    expect(readMeasure(n, 'acl.hop.single')).toBeNull();
  });

  it('never throws on old or odd notes', () => {
    const odd = [
      note('1', '2026-03-01', null),
      note('2', '2026-03-01', { objective: 'a string' }),
      note('3', '2026-03-01', { objective: { strength: 'bad', rom: [null, 4, { movement: 7 }], tests: [1, 'x', null] } }),
      note('4', '2026-03-01', { measures: [null, 'a', { measureId: 5 }], outcomes: 'x' }),
    ];
    for (const n of odd) {
      expect(readMeasure(n, 'strength.quad')).toBeNull();
      expect(readMeasure(n, 'acl.hop.single')).toBeNull();
      expect(readMeasure(n, 'not.a.measure')).toBeNull();
    }
  });

  it('derives the clinical date from the payload, the visit, or the save time', () => {
    expect(noteClinicalDate(note('a', '2026-03-01', {}))).toBe('2026-03-01');
    const bare = { ...note('b', '2026-03-09', null), assessmentPayload: {}, visitId: 'v1' };
    expect(noteClinicalDate(bare, new Map([['v1', '2026-03-02']]))).toBe('2026-03-02');
    expect(noteClinicalDate(bare)).toBe('2026-03-09');
  });

  it('reads the body weight from an assessment or a session note', () => {
    expect(readBodyWeight(note('a', '2026-03-01', { generalHealth: { weightKg: 70 } }))).toBe(70);
    expect(readBodyWeight(note('a', '2026-03-01', { vitals: { weightKg: 65 } }))).toBe(65);
    expect(readBodyWeight(note('a', '2026-03-01', {}))).toBeUndefined();
  });

  it('reads a typed figure only when the whole field is one number with an optional unit', () => {
    const read = (v: string) => {
      const n = note('s', '2026-03-05', {
        kind: 'session', objective: 'x',
        measures: [{ name: '20 m', measureId: 'speed.sprint20', unit: 's', value: v }],
      }, { noteMode: 'session' });
      return readMeasure(n, 'speed.sprint20')?.value;
    };
    expect(read('3.2s')).toBe(3.2);
    expect(read('3.4')).toBe(3.4);
    expect(read('12,5')).toBe(12.5);
    expect(read('1,430')).toBe(1430);
    expect(read('430cm')).toBe(430);
    expect(read(' 151 cm ')).toBe(151);
    expect(read('1:45')).toBeUndefined();
    expect(read('4/5')).toBeUndefined();
    expect(read('1,43,0')).toBeUndefined();
    expect(read('about 5')).toBeUndefined();
  });

  it('ignores a carried pin (last visit figure, not a new measurement)', () => {
    const n = note('s', '2026-03-05', {
      kind: 'session', objective: 'x',
      measures: [{ name: 'Hop', measureId: 'acl.hop.single', unit: 'cm', value: '151', right: '151', left: '168', carried: true }],
    }, { noteMode: 'session' });
    expect(readMeasure(n, 'acl.hop.single')).toBeNull();
  });

  it('a repeated value stays an earlier result after the note is completed', () => {
    const n = note('s', '2026-03-05', {
      kind: 'session', objective: 'x',
      measures: [{ name: 'Hop', measureId: 'acl.hop.single', unit: 'cm', value: '151', right: '151', left: '168', carried: false, measuredOn: '2026-02-20' }],
    }, { noteMode: 'session' });
    expect(readMeasure(n, 'acl.hop.single')).toBeNull();
  });

  it('gives a landing-only leg no number, so LSI treats it as one leg missing', () => {
    const n = note('a', '2026-03-01', tests({
      measureId: 'acl.hop.single', right: { trials: [160] }, left: {}, landing: { R: { quality: 'good' }, L: { quality: 'fair' } },
    }));
    const r = readMeasure(n, 'acl.hop.single')!;
    expect(r.left!.landing!.quality).toBe('fair');
    expect(r.left!.trials).toEqual([]);
    expect(lsiOf(r, 'R')).toMatchObject({ lsi: null, status: 'one_leg_missing' });
    expect(baselineFrom([r], 'R', '2026-06-01')).toBeNull();
  });
});
