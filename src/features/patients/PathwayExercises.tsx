import { useEffect, useMemo, useState } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { SessionNotePayload } from '@/domain/sessionNote';
import { usualExercises, type ExerciseDay, type SessionExercise, type UsualExercise } from '@/domain/sessionExercises';
import { lsiOf } from '@/domain/sports/derive';
import { latestReading, readingsOf, type EpisodeNote } from '@/domain/sports/episode';
import { goalRows } from '@/domain/sports/goals';
import { reactionNote } from '@/domain/sports/pace';
import { swellingUp, type MorningAfter } from '@/domain/sports/postOp';
import { exerciseCues, limitsOn, runPlan } from '@/domain/sports/treatmentSets';
import { repos } from '@/services';
import { usePathwayStatus } from './assessment/usePathwayStatus';
import { ExercisePicker } from './ExercisePicker';
import { SessionExercises } from './SessionExercises';

/** This therapist's session notes across the clinic, read once when the picker opens. */
function useUsual(open: boolean, clinicId: string, therapistId: string, phase: Parameters<typeof usualExercises>[1]): UsualExercise[] | undefined {
  const [found, setFound] = useState<UsualExercise[]>();
  useEffect(() => {
    if (!open) return;
    let live = true;
    setFound(undefined);
    repos.consultationNotes.listByClinic(clinicId)
      .then((all) => usualExercises(all.filter((n) => n.therapistId === therapistId && n.noteMode === 'session' && n.status === 'completed'), phase))
      // The list is a convenience: without it the suggestions still work.
      .catch(() => [])
      .then((list) => { if (live) setFound(list); });
    return () => { live = false; };
  }, [open, clinicId, therapistId, phase]);
  return found;
}

/** The exercise list of a patient on the ACL pathway: the day's rows with their cautions, and the picker for the phase. */
export function PathwayExercises({ payload, episode, today, clinicId, therapistId, value, history, morningAfter, session, flare, pickAt, onPick, onChange }: {
  /** The session as an assessment, holding the pathway (sessionAsAssessment). */
  payload: AssessmentPayloadV14;
  episode: readonly EpisodeNote[];
  /** The note's clinic date. */
  today: string;
  clinicId: string;
  therapistId: string;
  value: readonly SessionExercise[];
  history: readonly ExerciseDay[];
  morningAfter: MorningAfter | undefined;
  /** The session itself: when the condition card already links the knee to a recent move, the line here is not said twice. */
  session?: SessionNotePayload;
  /** A flare-up is ticked in today's safety question. */
  flare: boolean;
  /** Null when the picker is closed; a goal's id when opened from that goal, else ''. */
  pickAt: string | null;
  onPick: (at: string | null) => void;
  onChange: (next: SessionExercise[]) => void;
}) {
  const pathway = payload.pathway!;
  const { gates } = usePathwayStatus(payload, episode, today);
  const usual = useUsual(pickAt !== null, clinicId, therapistId, pathway.phase);
  const goals = useMemo(() => (gates ? goalRows(gates) : []), [gates]);
  const swollen = useMemo(() => (gates ? swellingUp(readingsOf(gates.ctx.episode, 'knee.effusion', gates.ctx.sinceDate), today) : false), [gates, today]);

  const said = useMemo(
    () => Boolean(reactionNote({ pathway, episode, payload: payload as unknown as Record<string, unknown>, session, today })),
    [pathway, episode, payload, session, today]
  );

  const quad = gates && latestReading(gates.ctx.episode, 'strength.quad', gates.ctx.sinceDate);
  const run = runPlan({
    pathway, history, morningAfter,
    quad: quad ? lsiOf(quad, pathway.side).lsi : null,
    unmet: goals.filter((g) => g.earlier && g.state === 'not_yet').map((g) => g.label),
    untested: goals.filter((g) => g.earlier && (g.state === 'todo' || g.state === 'retest')).map((g) => g.label),
  });
  // The phase goes with the exercise, so "your usual" can be offered phase by phase.
  const save = (next: SessionExercise[]) => onChange(next.map((e) => (e.phase === undefined ? { ...e, phase: pathway.phase } : e)));

  return (
    <>
      <SessionExercises
        clinicId={clinicId}
        value={value}
        history={history}
        injured={pathway.side}
        morningAfter={morningAfter}
        swollen={swollen}
        holdSaid={said}
        cues={(name) => exerciseCues(name, pathway, today)}
        held={(name) => swollen || flare || limitsOn(name, pathway, today).length > 0}
        readOnly={false}
        onPick={() => onPick('')}
        onChange={save}
      />
      {pickAt !== null && (
        <ExercisePicker
          pathway={pathway}
          phaseName={gates?.phaseDef.name ?? 'this phase'}
          goals={goals}
          focus={pickAt || null}
          today={today}
          list={value}
          history={history}
          usual={usual}
          run={run}
          therapistId={therapistId}
          onAdd={(list) => {
            save([...value, ...list]);
            onPick(null);
            document.getElementById('session-exercises')?.scrollIntoView?.({ block: 'center' });
          }}
          onClose={() => onPick(null)}
        />
      )}
    </>
  );
}
