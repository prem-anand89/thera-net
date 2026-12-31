import { useQuickFold } from './QuickView';
import { useEffect, useId, useMemo, useState } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import {
  ATHLETE_NUMBER_RANGES,
  athleteLine,
  LEG_DOMINANCE,
  parseAthleteNumber,
  POSITION_MAX_LENGTH,
  SEASON_PHASES,
  SPORT_LEVEL_LABELS,
  SPORT_LEVELS,
  SPORT_MAX_LENGTH,
  SPORT_SUGGESTIONS,
  TARGET_EVENT_NAME_MAX,
  type AthleteNumberKey,
  type AthleteProfile,
  type LegDominance,
  type SeasonPhase,
} from '@/domain/athleteProfile';
import { formatDateDMY } from '@/domain/fiscalYear';
import { CONFIGS } from '@/domain/sports/aclTemplate';
import { daysBetween, weeksSinceSurgery } from '@/domain/sports/time';
import { unlockedPacks, type PacksPatient } from '@/domain/sports/packs';
import { PARTICIPATION_LABELS, PARTICIPATION_STATUSES, type ParticipationStatus } from '@/domain/sports/participation';
import { toFriendlyMessage } from '@/lib/errors';
import { commitAthleteProfile, syncAthleteLatest } from './athleteProfileSave';
import { assessmentInputCls, Block, ChipButton, FieldRow, revealChipSmCls } from './AssessmentControls';

const LEG_LABELS: Record<LegDominance, string> = { right: 'Right', left: 'Left', both: 'Both' };
const SEASON_LABELS: Record<SeasonPhase, string> = {
  off_season: 'Off season',
  pre_season: 'Pre season',
  in_season: 'In season',
  post_season: 'Post season',
};

/** YYYY-MM-DD with a 4-digit year that is a real calendar day. */
function isRealIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

type DraftKey = 'sport' | 'position' | 'targetName' | 'targetDate' | AthleteNumberKey;
type Draft = Record<DraftKey, string>;

/** Usual training before the injury. (Shank length now lives on the Strength card; matches per month is no longer asked, old values stay valid.) */
const TRAINING_FIELDS: { key: AthleteNumberKey; label: string; step: string }[] = [
  { key: 'sessionsPerWeek', label: 'Sessions / week', step: '1' },
  { key: 'hoursPerWeek', label: 'Hours / week', step: '0.5' },
];

function draftFrom(p: AthleteProfile | null | undefined): Draft {
  return {
    sport: p?.sport ?? '',
    position: p?.position ?? '',
    targetName: p?.targetEvent?.name ?? '',
    targetDate: p?.targetEvent?.date ?? '',
    shankLengthCm: p?.shankLengthCm != null ? String(p.shankLengthCm) : '',
    sessionsPerWeek: p?.sessionsPerWeek != null ? String(p.sessionsPerWeek) : '',
    hoursPerWeek: p?.hoursPerWeek != null ? String(p.hoursPerWeek) : '',
    matchesPerMonth: p?.matchesPerMonth != null ? String(p.matchesPerMonth) : '',
  };
}

/** Quick picks for the position; anything else is typed. */
const POSITIONS: Readonly<Record<string, readonly string[]>> = {
  athletics: ['Sprints', 'Middle distance', 'Long distance', 'Jumps', 'Throws'],
  badminton: ['Singles', 'Doubles'],
  basketball: ['Guard', 'Forward', 'Center'],
  cricket: ['Batter', 'Fast bowler', 'Spin bowler', 'All-rounder', 'Wicketkeeper'],
  football: ['Goalkeeper', 'Defender', 'Midfielder', 'Winger', 'Striker'],
  hockey: ['Goalkeeper', 'Defender', 'Midfielder', 'Forward'],
  kabaddi: ['Raider', 'Defender', 'All-rounder'],
  tennis: ['Singles', 'Doubles'],
  volleyball: ['Setter', 'Hitter', 'Middle blocker', 'Libero'],
};

/** The target event against today, and against the usual earliest return after ACL surgery. A note, never a block. */
function targetLine(p: AthleteProfile, payload: AssessmentPayloadV14, today: string | undefined): { text: string; amber: boolean } | null {
  const e = p.targetEvent;
  if (!e?.name) return null;
  const days = e.date && today ? daysBetween(today, e.date) : null;
  if (!e.date || days === null) return { text: `Target: ${e.name}`, amber: false };
  const when = `${e.name}, ${formatDateDMY(e.date)}`;
  if (days < 0) return { text: `Target event has passed: ${when}`, amber: true };
  const ahead = days < 14 ? `in ${days} day${days === 1 ? '' : 's'}` : `in ${Math.floor(days / 7)} weeks`;
  const pathway = payload.pathway;
  const floor = pathway ? CONFIGS[pathway.kind].floorMonths : null;
  const months = pathway && floor !== null ? weeksSinceSurgery(pathway.surgeryDate, e.date)?.months : undefined;
  if (floor !== null && months !== undefined && months < floor) return { text: `Target: ${when} (${ahead}), ${months} months after surgery. The usual earliest is ${floor}.`, amber: true };
  return { text: `Target: ${when} (${ahead})`, amber: false };
}

/**
 * The Athlete block inside the Chief complaint section, shown only when the Sport pack is unlocked. It edits the
 * profile on the PATIENT (one profile serves every episode) and keeps a snapshot in the note (`athleteSnapshot`),
 * so a signed note still shows what was recorded that day. Chips save at once; text and number boxes save when the
 * box is left. Out-of-range numbers are refused here with the same limits as the database, so a save is never rejected.
 * A completed (read-only) note shows the snapshot.
 */
export function AthleteBlock({
  payload,
  patient,
  previous,
  onChange,
  readOnly,
  today,
}: {
  /** The note's clinic date. */
  today?: string;
  payload: AssessmentPayloadV14;
  patient: (PacksPatient & { id: string; athleteProfile?: AthleteProfile | null }) | null | undefined;
  previous?: AssessmentPayloadV14 | null;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const uid = useId();
  const fid = (k: string) => `${uid}-${k}`;
  const unlocked = useMemo(
    () => unlockedPacks(payload, patient, previous).some((p) => p.id === 'sport'),
    [payload, patient, previous]
  );
  const live = (patient?.athleteProfile ?? null) as AthleteProfile | null;
  const shown = readOnly ? payload.athleteSnapshot ?? null : live;
  const shownKey = JSON.stringify(shown);

  const [draft, setDraft] = useState<Draft>(() => draftFrom(shown));
  const [errors, setErrors] = useState<Partial<Record<DraftKey, string>>>({});
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const fold = useQuickFold(false);

  // The patient record can change under us (front desk edit, our own save, the shank box on the Strength card): follow it.
  useEffect(() => {
    setDraft(draftFrom(shown));
    setErrors({});
    if (patient?.id) syncAthleteLatest(patient.id, live);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey]);

  // Editable: needs the live Sport pack. Read-only: the note's own snapshot is shown whatever the patient does now.
  if ((!readOnly && !unlocked) || !shown) return null;
  const base: AthleteProfile = shown;

  /** `build` receives the latest committed profile and returns the next one; saves run one after another (shared with the shank box). */
  function commit(build: (cur: AthleteProfile) => AthleteProfile) {
    if (readOnly || !patient) return;
    commitAthleteProfile(patient.id, base, build, {
      onStart: () => setSaveError(null),
      onSaved: (clean) => {
        onChange((prev) => ({ ...prev, athleteSnapshot: clean }));
        setSaved(true);
      },
      onError: (e) => {
        setSaved(false);
        setSaveError(toFriendlyMessage(e));
      },
    });
  }

  function setErr(key: DraftKey, msg?: string) {
    setErrors((prev) => {
      const { [key]: _old, ...rest } = prev;
      void _old;
      return msg ? { ...rest, [key]: msg } : rest;
    });
  }

  function saveSport() {
    const sport = draft.sport.trim().slice(0, SPORT_MAX_LENGTH);
    if (!sport) {
      setErr('sport', 'Sport cannot be blank here. Use Edit patient to remove a sport.');
      return;
    }
    setErr('sport');
    commit((cur) => ({ ...cur, sport }));
  }

  function savePosition() {
    const position = draft.position.trim().slice(0, POSITION_MAX_LENGTH);
    commit((cur) => {
      const { position: _old, ...rest } = cur;
      void _old;
      return { ...rest, ...(position ? { position } : {}) };
    });
  }

  function saveNumber(key: AthleteNumberKey) {
    const parsed = parseAthleteNumber(key, draft[key]);
    if (parsed.error) {
      setErr(key, parsed.error);
      return;
    }
    setErr(key);
    commit((cur) => {
      const { [key]: _old, ...rest } = cur;
      void _old;
      return { ...rest, ...(parsed.value !== undefined ? { [key]: parsed.value } : {}) } as AthleteProfile;
    });
  }

  function saveTarget(nextName: string, nextDate: string) {
    const name = nextName.trim().slice(0, TARGET_EVENT_NAME_MAX);
    if (nextDate && !isRealIsoDate(nextDate)) {
      setErr('targetDate', 'Enter a valid date (day, month and a 4-digit year).');
      return;
    }
    setErr('targetDate');
    const dropTarget = (cur: AthleteProfile) => {
      const { targetEvent: _old, ...rest } = cur;
      void _old;
      return rest;
    };
    if (!name) {
      if (nextDate) {
        setErr('targetName', 'Add the event name to save its date.');
        return;
      }
      setErr('targetName');
      commit(dropTarget);
      return;
    }
    setErr('targetName');
    commit((cur) => ({ ...dropTarget(cur), targetEvent: { name, ...(nextDate ? { date: nextDate } : {}) } }));
  }

  const dis = readOnly;
  const positions = POSITIONS[base.sport.trim().toLowerCase()] ?? [];
  const textField = (key: DraftKey, id: string, props: Record<string, unknown>, onBlur: () => void) => (
    <input
      id={id}
      className={assessmentInputCls}
      value={draft[key]}
      disabled={dis}
      aria-invalid={errors[key] ? true : undefined}
      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      onBlur={onBlur}
      {...props}
    />
  );
  const errLine = (key: DraftKey) =>
    errors[key] ? (
      <p role="alert" className="mt-1 text-xs text-[var(--rust-text)]">
        {errors[key]}
      </p>
    ) : null;

  const participationChips = (
    <div role="group" aria-label="Participation now" className="flex flex-wrap gap-1.5">
      {PARTICIPATION_STATUSES.map((st: ParticipationStatus) => (
        <ChipButton
          key={st}
          selected={payload.participation === st}
          disabled={dis}
          onClick={() =>
            onChange((prev) => {
              const { participation: _old, ...rest } = prev;
              void _old;
              return prev.participation === st ? rest : { ...rest, participation: st };
            })
          }
        >
          {PARTICIPATION_LABELS[st]}
        </ChipButton>
      ))}
    </div>
  );
  const target = targetLine(base, payload, today);

  if (fold.folded && !readOnly) {
    const line = [athleteLine(base), base.seasonPhase ? SEASON_LABELS[base.seasonPhase] : ''].filter(Boolean).join(' · ');
    return (
      <div data-testid="athlete-block" className="mt-3 space-y-2 border-t border-[var(--border)] pt-3">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold text-[var(--muted)]">Athlete</span>
          <span className="text-[var(--ink)]">{line}</span>
          <button type="button" onClick={fold.open} className={revealChipSmCls}>+ Season, training & target event</button>
        </p>
        {target && <p data-testid="athlete-target" className={`w-fit rounded-md px-2 py-1 text-sm ${target.amber ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>{target.text}</p>}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-[var(--muted)]">Playing now</span>
          {participationChips}
        </div>
      </div>
    );
  }

  return (
    <div data-testid="athlete-block" className="mt-3 border-t-2 border-[var(--teal)]/30">
      <Block title="Athlete" subtitle={readOnly ? 'as recorded in this note' : undefined} testId="cc-block-athlete">
        <FieldRow label="Sport" htmlFor={fid('sport')}>
          {textField('sport', fid('sport'), { type: 'text', maxLength: SPORT_MAX_LENGTH, list: fid('sport-list'), autoComplete: 'off', placeholder: 'e.g. Football, running, gym' }, saveSport)}
          <datalist id={fid('sport-list')}>
            {SPORT_SUGGESTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          {errLine('sport')}
        </FieldRow>
        <FieldRow label="Level">
          <div role="group" aria-label="Level" className="flex flex-wrap gap-1.5">
            {SPORT_LEVELS.map((lvl) => (
              <ChipButton key={lvl} selected={base.level === lvl} disabled={dis} onClick={() => commit((cur) => ({ ...cur, level: lvl }))}>
                {SPORT_LEVEL_LABELS[lvl]}
              </ChipButton>
            ))}
          </div>
        </FieldRow>
        <FieldRow label="Position" htmlFor={fid('position')}>
          {textField('position', fid('position'), { type: 'text', maxLength: POSITION_MAX_LENGTH, placeholder: 'Optional' }, savePosition)}
          {!readOnly && positions.length > 0 && (
            <div role="group" aria-label="Common positions" className="mt-1.5 flex flex-wrap gap-1.5">
              {positions.map((p) => (
                <ChipButton key={p} selected={base.position === p} onClick={() => commit((cur) => { const { position: _old, ...rest } = cur; void _old; return cur.position === p ? rest : { ...rest, position: p }; })}>
                  {p}
                </ChipButton>
              ))}
            </div>
          )}
        </FieldRow>
        <FieldRow label="Leg dominance">
          <div role="group" aria-label="Leg dominance" className="flex flex-wrap gap-1.5">
            {LEG_DOMINANCE.map((leg) => (
              <ChipButton
                key={leg}
                selected={base.legDominance === leg}
                disabled={dis}
                onClick={() => {
                  commit((cur) => {
                    const { legDominance: _old, ...rest } = cur;
                    void _old;
                    return cur.legDominance === leg ? rest : { ...rest, legDominance: leg };
                  });
                }}
              >
                {LEG_LABELS[leg]}
              </ChipButton>
            ))}
          </div>
        </FieldRow>
        <FieldRow label="Season phase">
          <div role="group" aria-label="Season phase" className="flex flex-wrap gap-1.5">
            {SEASON_PHASES.map((ph) => (
              <ChipButton
                key={ph}
                selected={base.seasonPhase === ph}
                disabled={dis}
                onClick={() => {
                  commit((cur) => {
                    const { seasonPhase: _old, ...rest } = cur;
                    void _old;
                    return cur.seasonPhase === ph ? rest : { ...rest, seasonPhase: ph };
                  });
                }}
              >
                {SEASON_LABELS[ph]}
              </ChipButton>
            ))}
          </div>
        </FieldRow>
        <FieldRow label="Target event" htmlFor={fid('target')}>
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[10rem] flex-1">
              {textField('targetName', fid('target'), { type: 'text', maxLength: TARGET_EVENT_NAME_MAX, placeholder: 'e.g. State league final' }, () =>
                saveTarget(draft.targetName, draft.targetDate)
              )}
            </div>
            <input
              id={fid('target-date')}
              type="date"
              aria-label="Target event date"
              className={`${assessmentInputCls} !w-auto`}
              value={draft.targetDate}
              disabled={dis}
              onChange={(e) => {
                const date = e.target.value;
                setDraft((d) => ({ ...d, targetDate: date }));
                saveTarget(draft.targetName, date);
              }}
            />
          </div>
          {errLine('targetName')}
          {errLine('targetDate')}
          {target && <p className={`mt-1 text-xs ${target.amber ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>{target.text}</p>}
        </FieldRow>
        <FieldRow label="Usual training (before the injury)">
          <div className="flex flex-wrap items-start gap-3">
            {TRAINING_FIELDS.map((f) => (
              <div key={f.key} className="w-32">
                <label htmlFor={fid(f.key)} className="mb-0.5 block text-xs text-[var(--muted)]">
                  {f.label}
                </label>
                {textField(
                  f.key,
                  fid(f.key),
                  { type: 'number', inputMode: 'decimal', min: ATHLETE_NUMBER_RANGES[f.key].min, max: ATHLETE_NUMBER_RANGES[f.key].max, step: f.step, className: `${assessmentInputCls} min-h-11` },
                  () => saveNumber(f.key)
                )}
                {errLine(f.key)}
              </div>
            ))}
          </div>
        </FieldRow>
        <FieldRow label="Participation now">
          {participationChips}
        </FieldRow>
        {!readOnly && (
          <p aria-live="polite" className="mt-2 text-xs text-[var(--muted)]">
            {saveError ? <span className="text-[var(--rust-text)]">{saveError}</span> : saved ? 'Saved to the patient' : 'Changes save to the patient record'}
          </p>
        )}
      </Block>
    </div>
  );
}
