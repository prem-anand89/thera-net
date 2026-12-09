import { describe, expect, it } from 'vitest';
import {
  ageFromDateOfBirth,
  athleteLine,
  athleteProfileFromForm,
  patientAge,
  sameAthleteProfile,
  type AthleteProfile,
} from './athleteProfile';

describe('ageFromDateOfBirth', () => {
  it('counts whole years, turning on the birthday', () => {
    expect(ageFromDateOfBirth('2008-12-10', '2026-12-09')).toBe(17);
    expect(ageFromDateOfBirth('2008-12-09', '2026-12-09')).toBe(18);
    expect(ageFromDateOfBirth('2008-01-31', '2026-02-01')).toBe(18);
  });
  it('handles a 29 February birthday', () => {
    expect(ageFromDateOfBirth('2004-02-29', '2026-02-28')).toBe(21);
    expect(ageFromDateOfBirth('2004-02-29', '2026-03-01')).toBe(22);
  });
  it('returns null for missing, malformed, impossible or future dates', () => {
    expect(ageFromDateOfBirth(null, '2026-12-09')).toBeNull();
    expect(ageFromDateOfBirth('', '2026-12-09')).toBeNull();
    expect(ageFromDateOfBirth('12/09/2000', '2026-12-09')).toBeNull();
    expect(ageFromDateOfBirth('2001-02-30', '2026-12-09')).toBeNull();
    expect(ageFromDateOfBirth('2027-01-01', '2026-12-09')).toBeNull();
  });
});

describe('patientAge', () => {
  it('prefers the date of birth over the typed age', () => {
    expect(patientAge({ age: 15, dateOfBirth: '2008-12-09' }, '2026-12-09')).toBe(18);
  });
  it('falls back to the typed age', () => {
    expect(patientAge({ age: 40, dateOfBirth: null }, '2026-12-09')).toBe(40);
    expect(patientAge({ age: 40, dateOfBirth: 'bad' }, '2026-12-09')).toBe(40);
    expect(patientAge({ age: null }, '2026-12-09')).toBeNull();
    expect(patientAge(null, '2026-12-09')).toBeNull();
  });
});

describe('athleteProfileFromForm', () => {
  it('is null when the sport is blank', () => {
    expect(athleteProfileFromForm({ sport: '  ', level: 'club', position: 'Winger' })).toBeNull();
    expect(athleteProfileFromForm({ sport: '', level: '', position: '' })).toBeNull();
  });
  it('counts a sport with no level as Recreational', () => {
    expect(athleteProfileFromForm({ sport: 'Running', level: '', position: '' })).toEqual({
      sport: 'Running',
      level: 'recreational',
    });
  });
  it('trims and keeps only filled fields', () => {
    expect(athleteProfileFromForm({ sport: ' Football ', level: 'state', position: ' ' })).toEqual({
      sport: 'Football',
      level: 'state',
    });
  });
  it('keeps the fields the form does not show', () => {
    const existing: AthleteProfile = {
      sport: 'Cricket',
      level: 'club',
      position: 'Bowler',
      legDominance: 'right',
      seasonPhase: 'in_season',
      shankLengthCm: 42,
    };
    expect(athleteProfileFromForm({ sport: 'Cricket', level: 'state', position: '' }, existing)).toEqual({
      sport: 'Cricket',
      level: 'state',
      legDominance: 'right',
      seasonPhase: 'in_season',
      shankLengthCm: 42,
    });
  });
});

describe('sameAthleteProfile and athleteLine', () => {
  it('ignores key order and undefined values', () => {
    expect(sameAthleteProfile({ sport: 'A', level: 'club' }, { level: 'club', sport: 'A', position: undefined })).toBe(true);
    expect(sameAthleteProfile({ sport: 'A', level: 'club' }, null)).toBe(false);
    expect(sameAthleteProfile(null, undefined)).toBe(true);
  });
  it('writes one line', () => {
    expect(athleteLine({ sport: 'Football', level: 'state', position: 'Winger' })).toBe('Football · State · Winger');
    expect(athleteLine({ sport: 'Running', level: 'recreational' })).toBe('Running · Recreational');
  });
});
