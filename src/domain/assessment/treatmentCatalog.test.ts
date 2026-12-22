import { describe, expect, it } from 'vitest';
import type { InterventionDoseV14 } from './payload';
import {
  DEFAULT_ROWS,
  TREATMENT_CATALOG,
  USUAL_MIN_NOTES,
  findTreatment,
  moreTreatments,
  sameAsLastTime,
  searchTreatments,
  treatmentLabel,
  treatmentRows,
  usualTreatments,
} from './treatmentCatalog';

const dose = (
  type: string,
  category: InterventionDoseV14['category'],
  extra: Partial<InterventionDoseV14> = {}
) => ({ type, category, ...extra }) as InterventionDoseV14;
const note = (...d: InterventionDoseV14[]) => ({ treatment: { interventionDosage: d } });

describe('treatment catalog', () => {
  it('has unique full names and every default row item is listed', () => {
    const names = TREATMENT_CATALOG.map((t) => t.full);
    expect(new Set(names).size).toBe(names.length);
    for (const row of Object.values(DEFAULT_ROWS))
      for (const f of row) expect(findTreatment(f)).toBeDefined();
  });

  it('includes SWD and renames spinal decompression to traction', () => {
    expect(findTreatment('SWD (shortwave diathermy)')?.category).toBe('Modality');
    expect(findTreatment('Traction / spinal decompression')).toBeDefined();
    expect(findTreatment('Spinal Decompression')).toBeUndefined();
  });

  it('uses a 6-pill default Modality row and finds newer modalities by alias', () => {
    const rows = treatmentRows({ usual: null });
    const modality = rows.find((r) => r.category === 'Modality')!;
    expect(modality.items).toEqual([
      'Heat/ice',
      'Laser',
      'Shockwave',
      'TENS',
      'IFC',
      'Ultrasound',
    ]);
    expect(searchTreatments('mrt').hits[0]?.full).toBe('Matrix Rhythm Therapy (MRT)');
    expect(searchTreatments('pemf').hits[0]?.full).toBe('PEMF (pulsed electromagnetic field)');
    expect(searchTreatments('tecar').hits[0]?.full).toBe('TECAR (diathermy)');
    expect(searchTreatments('ir').hits[0]?.full).toBe('Infrared (IR)');
    expect(searchTreatments('mens').hits[0]?.full).toBe('Microcurrent');
    expect(searchTreatments('theragun').hits[0]?.full).toBe('Theragun');
    expect(searchTreatments('hydro').hits[0]?.full).toBe('Hydrotherapy');
    expect(searchTreatments('photobiomodulation').hits[0]?.full).toBe('Laser');
    expect(searchTreatments('cold laser').hits[0]?.full).toBe('Laser');
  });

  it('shows short labels but keeps typed text as is', () => {
    expect(treatmentLabel('Proprioception/balance training')).toBe('Balance / proprio');
    expect(treatmentLabel('Cupping')).toBe('Cupping');
  });
});

describe('searchTreatments', () => {
  it('finds clinic shorthand', () => {
    expect(searchTreatments('IFT').hits[0]?.full).toBe('IFC');
    expect(searchTreatments('mob').hits[0]?.full).toBe('Joint mobilisation');
    expect(searchTreatments('kt').hits[0]?.full).toBe('Taping/KT');
    expect(searchTreatments('met').hits[0]?.full).toBe('Muscle Energy Technique (METs)');
    expect(searchTreatments('traction').hits[0]?.full).toBe('Traction / spinal decompression');
    expect(searchTreatments('ecc').hits[0]?.full).toBe('Eccentric loading');
  });

  it('offers a custom add when nothing matches exactly', () => {
    const r = searchTreatments('cupping');
    expect(r.hits).toHaveLength(0);
    expect(r.offerCustom).toBe('Cupping');
    expect(searchTreatments('TENS').offerCustom).toBeNull();
    expect(searchTreatments('   ').offerCustom).toBeNull();
  });
});

describe('usualTreatments and treatmentRows', () => {
  const habit = note(
    dose('IFC', 'Modality'),
    dose('SWD (shortwave diathermy)', 'Modality'),
    dose('Traction / spinal decompression', 'Modality'),
    dose('Heat/ice', 'Modality'),
    dose('Laser', 'Modality'),
    dose('Shockwave', 'Modality'),
    dose('Joint mobilisation', 'Manual therapy'),
    dose('Cupping', 'Manual therapy')
  );

  it('waits for enough notes', () => {
    expect(usualTreatments(Array(USUAL_MIN_NOTES - 1).fill(habit))).toBeNull();
    expect(usualTreatments(Array(USUAL_MIN_NOTES).fill(habit))).not.toBeNull();
  });

  it('counts each treatment once per note and learns typed treatments', () => {
    const doubled = note(dose('IFC', 'Modality'), dose('IFC', 'Modality'));
    const u = usualTreatments([...Array(USUAL_MIN_NOTES).fill(habit), doubled])!;
    expect(u['Modality']).toHaveLength(6);
    expect(u['Manual therapy']).toContain('Cupping');
  });

  it('uses habits only for a full row, in fixed list order', () => {
    const u = usualTreatments(Array(USUAL_MIN_NOTES).fill(habit));
    const rows = treatmentRows({ usual: u });
    const modality = rows.find((r) => r.category === 'Modality')!;
    expect(modality.source).toBe('usual');
    expect(modality.items).toEqual([
      'Heat/ice',
      'Laser',
      'Shockwave',
      'IFC',
      'SWD (shortwave diathermy)',
      'Traction / spinal decompression',
    ]);
    // Manual has only 2 habits → defaults stay
    expect(rows.find((r) => r.category === 'Manual therapy')!.source).toBe('default');
  });

  it('lens swaps only the Exercise row; Neuro wins over Cardio', () => {
    const rows = treatmentRows({ usual: null, neuro: true, cardio: true });
    expect(rows.map((r) => r.source)).toEqual(['default', 'default', 'neuro']);
    expect(treatmentRows({ usual: null, cardio: true })[2]!.items).toContain('ACBT');
  });
});

describe('moreTreatments', () => {
  it('never repeats the row and puts neuro / cardio groups last without a lens', () => {
    const rows = treatmentRows({ usual: null });
    for (const row of rows) {
      const more = moreTreatments(row).flatMap((g) => g.items);
      for (const f of row.items) expect(more).not.toContain(f);
    }
    const groups = moreTreatments(rows[2]!).map((g) => g.group);
    expect(groups.slice(-2)).toEqual(['Neuro', 'Cardio']);
  });

  it('puts the lens group first', () => {
    const rows = treatmentRows({ usual: null, cardio: true });
    expect(moreTreatments(rows[2]!, { cardio: true })[0]!.group).toBe('Cardio');
  });
});

describe('sameAsLastTime', () => {
  it('copies dose details, clears response, skips what is already added', () => {
    const prev = [
      dose('IFC', 'Modality', { parameters: '4000 Hz', duration: '10 min', response: 'Better' }),
      dose('Joint mobilisation', 'Manual therapy'),
    ];
    const out = sameAsLastTime(prev, [dose('joint mobilisation', 'Manual therapy')]);
    expect(out).toEqual([
      { type: 'IFC', category: 'Modality', parameters: '4000 Hz', duration: '10 min' },
    ]);
    expect(sameAsLastTime(undefined, [])).toEqual([]);
  });
});
