import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from './catalogs';
import {
  conditionCautions,
  conditionParts,
  isBloodThinnerName,
  medicationParts,
  medicationsOf,
  splitMedicineNames,
} from './historyLists';
import { safetyAlerts } from './safetyAlerts';
import { historySentence } from './sentences/history';

describe('history lists', () => {
  it('reads the old medications line as Current entries', () => {
    const h = { medications: 'NSAIDs, metformin 500 mg' };
    expect(medicationsOf(h).map((m) => m.name)).toEqual(['NSAIDs', 'metformin 500 mg']);
    expect(medicationParts(h)).toEqual({ current: ['NSAIDs', 'metformin 500 mg'], past: [] });
  });

  it('splits pasted lists on commas, semicolons and new lines', () => {
    expect(splitMedicineNames('metformin, amlodipine;\n pan 40 ')).toEqual(['metformin', 'amlodipine', 'pan 40']);
  });

  it('prints current and past medicines, with injection site and period', () => {
    const h = {
      medicationList: [
        { name: 'Metformin 500 mg BD', status: 'Current' as const, period: 'since 2018' },
        { name: 'Corticosteroid injection', status: 'Past' as const, site: 'R shoulder', period: 'Sep 2026', reason: 'impingement' },
      ],
    };
    expect(medicationParts(h)).toEqual({
      current: ['Metformin 500 mg BD (since 2018)'],
      past: ['Corticosteroid injection, R shoulder (Sep 2026) — impingement'],
    });
  });

  it('splits conditions into current and past, with status, date and note', () => {
    const h = {
      medicalConditions: ['Diabetes', 'Cancer', 'Pulmonary TB'],
      conditionDetails: {
        Diabetes: { since: '2018', note: 'controlled' },
        Cancer: { status: 'In remission' as const, since: '2022', treatment: 'oncology review yearly' },
        'Pulmonary TB': { status: 'Past' as const, since: '2009' },
      },
    };
    expect(conditionParts(h)).toEqual({
      current: [
        'Diabetes (2018) — controlled',
        'Cancer (in remission, 2022); under treatment: oncology review yearly',
      ],
      past: ['Pulmonary TB (2009)'],
    });
  });

  it('only highlights what changes treatment: active cancer yes, cancer in remission no', () => {
    const base = { medicalConditions: ['Cancer', 'Osteoporosis'] };
    expect(conditionCautions({ ...base, conditionDetails: { Cancer: { status: 'Active' } } })).toEqual([
      'Active cancer',
      'Osteoporosis',
    ]);
    expect(conditionCautions({ ...base, conditionDetails: { Cancer: { status: 'In remission' } } })).toEqual([
      'Osteoporosis',
    ]);
    expect(
      conditionCautions({
        medicalConditions: ['Cancer'],
        conditionDetails: { Cancer: { status: 'In remission', cautions: ['Lymphoedema risk'] } },
      })
    ).toEqual(['Lymphoedema risk']);
    expect(
      conditionCautions({ medicalConditions: ['Osteoporosis'], conditionDetails: { Osteoporosis: { status: 'Past' } } })
    ).toEqual([]);
  });

  it('shows cautions as quiet alerts, never red flags', () => {
    const p = emptyPayloadV14();
    p.history.medicalConditions = ['Cancer'];
    p.history.conditionDetails = { Cancer: { status: 'In remission', cautions: ['Lymphoedema risk'] } };
    const alerts = safetyAlerts(p);
    expect(alerts).toEqual([{ label: 'Condition', text: 'Lymphoedema risk', tone: 'caution' }]);
  });

  it('recognises blood thinners by drug name', () => {
    expect(isBloodThinnerName('Apixaban 5 mg')).toBe(true);
    expect(isBloodThinnerName('Metformin')).toBe(false);
  });

  it('keeps old notes printing exactly as before', () => {
    const p = emptyPayloadV14();
    p.history.medicalConditions = ['Diabetes', 'Hypertension'];
    p.history.medications = 'NSAIDs';
    expect(historySentence(p, 'print')).toBe('Medical conditions: Diabetes, Hypertension. Medications: NSAIDs.');
  });
});
