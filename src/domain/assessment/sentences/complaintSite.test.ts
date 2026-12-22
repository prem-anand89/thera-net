import { describe, expect, it } from 'vitest';
import { emptyPayloadV14 } from '../catalogs';
import type { AssessmentPayloadV14, ChiefComplaintV14 } from '../payload';
import { assessmentPrintModel } from '../printModel';
import { chiefComplaintSentence } from './chiefComplaint';
import { complaintSubject, onsetClause, siteCoveredBy } from './complaintSite';
import { secondarySentence } from './secondary';

function cc(patch: Partial<ChiefComplaintV14>): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  p.chiefComplaint = { ...p.chiefComplaint, ...patch };
  return p;
}

describe('complaintSubject', () => {
  it('limb: side + area + symptom; areas on one complaint join with "and"', () => {
    expect(complaintSubject({ complaintAreas: ['buttock'], side: 'Right' }, ['Pain'])).toBe('right buttock pain');
    expect(complaintSubject({ complaintAreas: ['shoulder', 'scapula'], side: 'Right' }, ['Pain', 'Stiffness'])).toBe(
      'right shoulder and periscapular pain and stiffness',
    );
  });
  it('spine / head use "-sided"; Central and Bilateral read as such', () => {
    expect(complaintSubject({ complaintAreas: ['lowBack'], side: 'Left' }, ['Pain'])).toBe('left-sided low back pain');
    expect(complaintSubject({ complaintAreas: ['abdomen'], side: 'Central' }, ['Pain'])).toBe('central abdominal pain');
  });
  it('radiating pain names where it goes; numbness follows with "with"', () => {
    expect(
      complaintSubject(
        { complaintAreas: ['buttock'], side: 'Right', radiatesTo: ['foot'] },
        ['Radiating pain', 'Numbness/tingling'],
      ),
    ).toBe('right buttock pain radiating to the foot with numbness and tingling');
  });
  it('a central trunk complaint spells out its radiation side; Bilateral reads "both"', () => {
    expect(
      complaintSubject({ complaintAreas: ['lowBack'], side: 'Central', radiationSide: 'Right', radiatesTo: ['foot'] }, ['Radiating pain']),
    ).toBe('central low back pain radiating to the right foot');
    expect(
      complaintSubject({ complaintAreas: ['lowBack'], side: 'Central', radiationSide: 'Bilateral', radiatesTo: ['foot'] }, ['Radiating pain']),
    ).toBe('central low back pain radiating to both feet');
  });
  it('stored destinations are ignored without the Radiating pain symptom', () => {
    expect(complaintSubject({ complaintAreas: ['knee'], side: 'Left', radiatesTo: ['foot'] }, ['Pain'])).toBe('left knee pain');
  });
  it('head / face problems name the complaint', () => {
    expect(complaintSubject({ complaintAreas: ['head'], side: 'Bilateral' }, ['Pain'], ['Headache'])).toBe('bilateral headache');
    expect(complaintSubject({ complaintAreas: ['face'], side: 'Left' }, ['Pain'], ['Jaw (TMJ)'])).toBe('left-sided TMJ pain');
    expect(complaintSubject({ complaintAreas: ['head', 'neck', 'shoulder'], side: 'Right' }, ['Pain'], ['Headache'])).toBe(
      'right-sided headache with neck and shoulder pain',
    );
  });
  it('no symptom yet: "complaint"', () => {
    expect(complaintSubject({ complaintAreas: ['knee'], side: 'Right' }, [])).toBe('right knee complaint');
  });
});

describe('onsetClause / siteCoveredBy', () => {
  it('onset wording', () => {
    expect(onsetClause('Insidious', '1-4 weeks', undefined)).toBe('gradual onset, present for 1–4 weeks');
    expect(onsetClause('Sudden', undefined, { n: 2, unit: 'weeks' })).toBe('sudden onset, 2 weeks ago');
    expect(onsetClause('Insidious', 'Years', undefined)).toBe('gradual onset, present for several years');
    expect(onsetClause(undefined, '6+ months', undefined)).toBe('present for over 6 months');
  });
  it('typed text covers the site only when it names every area, the side and every destination', () => {
    const site = { complaintAreas: ['shoulder' as const, 'scapula' as const], side: 'Right' };
    expect(siteCoveredBy('Right shoulder pain on overhead reach', site, ['Pain'])).toBe(false); // scapula missing
    expect(siteCoveredBy('Right shoulder and shoulder blade pain', site, ['Pain'])).toBe(true);
    expect(siteCoveredBy('Buttock pain when sitting', { complaintAreas: ['buttock'], side: 'Right' }, ['Pain'])).toBe(false); // no side
  });
});

describe('chief complaint sentence with areas', () => {
  it('one clinical sentence: subject; onset; course. Pain (NRS).', () => {
    const p = cc({
      anatomicalRegion: 'Hip',
      complaintAreas: ['buttock'],
      side: 'Right',
      primaryComplaint: ['Radiating pain', 'Numbness/tingling'],
      radiatesTo: ['foot'],
      onset: 'Insidious',
      since: '1-4 weeks',
      episodePattern: 'Recurrent',
      trend: 'Worsening',
      painProfile: { nrs: { current: 6 }, aggravating: [], easing: [] },
    });
    expect(chiefComplaintSentence(p, 'fold')).toBe(
      'Right buttock pain radiating to the foot with numbness and tingling; gradual onset, present for 1–4 weeks; recurrent, worsening. Pain 6/10 (NRS).',
    );
  });
  it('the reported headache example', () => {
    const p = cc({
      anatomicalRegion: 'Head / Face',
      complaintAreas: ['head'],
      headFaceProblems: ['Headache'],
      side: 'Bilateral',
      primaryComplaint: ['Pain'],
      onset: 'Insidious',
      since: 'Years',
      episodePattern: 'Chronic',
      trend: 'Stable',
      painProfile: { nrs: { current: 5 }, aggravating: [], easing: [] },
    });
    expect(chiefComplaintSentence(p, 'fold')).toBe(
      'Bilateral headache; gradual onset, present for several years; chronic, currently stable. Pain 5/10 (NRS).',
    );
  });
  it('typed text leads; whatever it does not say is still written', () => {
    const p = cc({
      presentingProblem: 'Right shoulder pain on overhead reach',
      anatomicalRegion: 'Shoulder',
      complaintAreas: ['shoulder', 'scapula'],
      side: 'Right',
      primaryComplaint: ['Pain'],
    });
    expect(chiefComplaintSentence(p, 'fold')).toBe(
      'Right shoulder pain on overhead reach. Right shoulder and periscapular pain.',
    );
    const covered = cc({
      presentingProblem: 'Right buttock pain when sitting',
      anatomicalRegion: 'Hip',
      complaintAreas: ['buttock'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      onset: 'Sudden',
      since: '1-4 weeks',
    });
    expect(chiefComplaintSentence(covered, 'fold')).toBe('Right buttock pain when sitting. Sudden onset, 1–4 weeks ago.');
  });
  it('a pain score is not printed when neither Pain nor Radiating pain is selected', () => {
    const p = cc({
      anatomicalRegion: 'Ankle / Foot',
      complaintAreas: ['ankle'],
      side: 'Left',
      primaryComplaint: ['Stiffness'],
      painProfile: { nrs: { current: 4 }, aggravating: [], easing: [] },
    });
    expect(chiefComplaintSentence(p, 'fold')).toBe('Left ankle stiffness.');
  });
  it('a note without areas keeps its old wording', () => {
    const p = cc({ anatomicalRegion: 'Knee', side: 'Right', primaryComplaint: ['Pain'], painProfile: { nrs: { current: 5 }, aggravating: [], easing: [] } });
    expect(chiefComplaintSentence(p, 'fold')).toBe('Right knee pain. Pain is 5/10.');
  });
  it('print: the pain row keeps its scores with the new pain wording', () => {
    const p = cc({
      anatomicalRegion: 'Knee',
      complaintAreas: ['knee'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      painProfile: { nrs: { current: 5, worst: 8 }, aggravating: [], easing: [], pattern: 'Intermittent' },
    });
    const model = assessmentPrintModel(p, { noteId: 'n1' });
    const section = model.sections.find((s) => s.id === 'chief-complaint');
    const row = section?.rows.find((r) => r.label === 'Pain');
    const text = (row?.lines ?? []).flat().map((sp) => (sp as { text: string }).text).join('');
    expect(text).toBe('5/10 now · 8/10 worst · intermittent');
  });
  it('prints new non-mechanical triggers and keeps legacy "Stress or long screen time" (C1)', () => {
    const p = cc({
      anatomicalRegion: 'Head / Face',
      complaintAreas: ['head'],
      headFaceProblems: ['Headache'],
      primaryComplaint: ['Pain'],
      painProfile: {
        nrs: { current: 6 },
        aggravating: [],
        easing: [],
        aggravatingNonMechanical: ['Stress', 'Poor sleep', 'Skipped meals / dehydration', 'Weather / cold / AC'],
      },
    });
    const out = chiefComplaintSentence(p, 'print');
    expect(out).toContain('stress');
    expect(out).toContain('poor sleep');
    expect(out).toContain('skipped meals / dehydration');
    expect(out).toContain('weather / cold / AC');

    const legacy = cc({
      anatomicalRegion: 'Head / Face',
      complaintAreas: ['head'],
      primaryComplaint: ['Pain'],
      painProfile: {
        nrs: { current: 5 },
        aggravating: [],
        easing: [],
        aggravatingNonMechanical: ['Stress or long screen time'],
      },
    });
    expect(chiefComplaintSentence(legacy, 'print')).toContain('stress or long screen time');
  });
});

describe('secondary complaint with areas', () => {
  it('uses the same subject wording', () => {
    const p = cc({
      anatomicalRegion: 'Knee',
      secondaryComplaints: [{ id: 's1', complaintAreas: ['heel'], region: 'Ankle / Foot', side: 'Left', symptoms: ['Pain'], onset: 'Insidious', since: '1-3 months', trend: 'Stable' }],
    });
    expect(secondarySentence(p, 'print')).toBe(
      'Secondary complaint: left heel pain, gradual onset, present for 1–3 months; currently stable.',
    );
  });

  it('prints exact range durations with an en-dash', () => {
    const p = cc({
      anatomicalRegion: 'Knee',
      complaintAreas: ['knee'],
      side: 'Right',
      primaryComplaint: ['Pain'],
      onset: 'Insidious',
      since: 'Years',
      sinceExact: { n: 15, unit: 'years', to: 20 },
    });
    expect(chiefComplaintSentence(p, 'fold')).toContain('present for 15–20 years');
  });
});
