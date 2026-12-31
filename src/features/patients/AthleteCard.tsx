import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { linkChip } from '@/components/ui';
import { compareNotesByClinicalDateDesc } from '@/domain/assessment/clinicalPicture';
import { latestPathwayNote } from '@/domain/assessment/freshAssessment';
import { upcastToV14 } from '@/domain/assessment/upcast';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { athleteLine, type AthleteProfile, type LegDominance, type SeasonPhase } from '@/domain/athleteProfile';
import { formatDateDMOrYear } from '@/domain/fiscalYear';
import { isAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { clearanceLevelLabel, clearanceOutcomeLabel } from '@/domain/sports/clearance';
import { BASE_PHASES, keyTiles, phaseDef, type TileDef, type TileValue } from '@/domain/sports/aclTemplate';
import { loadEpisodeNotes, type EpisodeNote } from '@/domain/sports/episode';
import { measureDef } from '@/domain/sports/measures';
import { latestParticipation, PARTICIPATION_LABELS, type ParticipationStatus } from '@/domain/sports/participation';
import { goalSummary } from '@/domain/sports/goals';
import { buildPathwayStatus } from '@/domain/sports/pathwayStatus';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { limitLine, openLimits } from '@/domain/sports/limits';
import { reinjuryLine } from '@/domain/sports/reinjury';
import { daysUntil, pathwayReminders } from '@/domain/sports/reminders';
import { weeksSinceSurgery } from '@/domain/sports/time';
import type { ConsultationNote, Patient } from '@/domain/types';

const SEASON_LABELS: Record<SeasonPhase, string> = {
  off_season: 'Off-season',
  pre_season: 'Pre-season',
  in_season: 'In-season',
  post_season: 'Post-season',
};

const LEG_DOM_LABELS: Record<LegDominance, string> = {
  right: 'R leg dom',
  left: 'L leg dom',
  both: 'Both legs dom',
};

const PARTICIPATION_DOT: Record<ParticipationStatus, string> = {
  full: 'bg-[var(--teal)]',
  modified: 'bg-[var(--amber)]',
  out: 'bg-[var(--rust)]',
};

function formatTileMain(tile: TileValue, def: TileDef | undefined): string {
  if (tile.text) return tile.text;
  if (tile.value === null) return '—';
  if (def?.kind === 'lsi') return `${tile.value}%`;
  const unit = measureDef(tile.measureId)?.unit;
  if (def?.kind === 'involved' && unit) return `${tile.value}${unit === '°' ? '°' : ` ${unit}`}`;
  return String(tile.value);
}

function formatTileSub(tile: TileValue, def: TileDef | undefined): string | null {
  const parts: string[] = [];
  if (tile.previous !== undefined && tile.previous !== null && tile.value !== null) {
    if (def?.kind === 'lsi') {
      parts.push(`was ${tile.previous}%`);
    } else {
      const delta = Math.round((tile.value - tile.previous) * 10) / 10;
      parts.push(delta > 0 ? `+${delta}` : `${delta}`);
    }
  }
  if (tile.vsBaseline !== undefined && tile.vsBaseline !== null) {
    parts.push(`${tile.vsBaseline}% of base`);
  }
  return parts.length ? parts.join(' · ') : null;
}

function identitySegments(
  profile: AthleteProfile | null | undefined,
  pathway: AssessmentPayloadV14['pathway'],
  today: string,
): string[] {
  const parts: string[] = [];
  if (profile) {
    parts.push(athleteLine(profile));
    if (profile.seasonPhase) parts.push(SEASON_LABELS[profile.seasonPhase]);
    if (profile.legDominance) parts.push(LEG_DOM_LABELS[profile.legDominance]);
  }
  if (pathway) {
    const side = pathway.side === 'R' ? 'Right' : 'Left';
    if (pathway.kind === 'nonop') {
      parts.push(`Non-op ACL (${side})`);
    } else if (pathway.status === 'planned_surgery') {
      parts.push(`Pre-op ACL (${side})`);
    } else {
      const ws = weeksSinceSurgery(pathway.surgeryDate, today);
      if (ws && ws.weeks >= 0) {
        parts.push(`${ws.approximate ? '~' : ''}${ws.weeks} wk post-op ACL`);
      } else {
        parts.push(`Post-op ACL (${side})`);
      }
    }
  }
  return parts;
}

/**
 * Athlete card on Patient Profile (Sports Step 3a, spec §5).
 * Shown for an ACL pathway, and (with sports switched on) for an athlete profile.
 * Reads all metrics through the existing sports domain helpers (`loadEpisodeNotes`, `buildPathwayStatus`,
 * `goalSummary`, `keyTiles`, `pathwayReminders`, `latestParticipation`) — never re-derives rules.
 */
export function AthleteCard({
  patient,
  notes,
  activeEnrollmentId,
  visitDates,
  today,
  timezone,
  backTo,
}: {
  patient: Pick<Patient, 'id' | 'athleteProfile'>;
  notes: readonly ConsultationNote[];
  activeEnrollmentId?: string | null;
  visitDates: ReadonlyMap<string, string>;
  today: string;
  timezone?: string | null;
  backTo: PatientProfileBackTarget;
}) {
  const sportsOn = isAclPathwayEnabled();

  const derived = useMemo(() => {
    // Resolve the episode: prefer the active consultation_notes enrollment, else the latest completed assessment's enrollment.
    const completedAssessments = notes.filter(
      (n) => n.status === 'completed' && !n.reopenedAt && n.noteMode !== 'session' && n.assessmentPayload,
    );
    const enrollmentId =
      activeEnrollmentId ??
      [...completedAssessments].sort((a, b) => compareNotesByClinicalDateDesc(a, b, visitDates, timezone ?? undefined))[0]?.enrollmentId ??
      null;

    // The pathway as it stands now: an assessment's, or a later session's that moved it on.
    const pathwayNote = enrollmentId ? latestPathwayNote(notes, enrollmentId) : undefined;
    const pathway = pathwayNote?.assessmentPayload?.pathway as PathwayRecord | undefined;
    const profile = patient.athleteProfile ?? null;
    if (!pathway && !(sportsOn && profile)) return null;
    const episode: EpisodeNote<ConsultationNote>[] = enrollmentId
      ? loadEpisodeNotes(notes, enrollmentId, { visitDates, timezone, pathway: pathway ?? null })
      : [];

    // Pick the newest assessment note in the episode (preferring one with an attached pathway).
    let latestAssessment: { note: EpisodeNote<ConsultationNote>; payload: AssessmentPayloadV14 } | null = null;
    let latestWithPathway: { note: EpisodeNote<ConsultationNote>; payload: AssessmentPayloadV14 } | null = null;
    for (const e of episode) {
      if (e.note.noteMode === 'session' || !e.note.assessmentPayload) continue;
      const payload = upcastToV14(e.note.assessmentPayload);
      latestAssessment = { note: e, payload };
      if (payload.pathway) latestWithPathway = { note: e, payload };
    }

    const chosen = latestWithPathway ?? latestAssessment;

    // The assessment stays in the episode at its own date, so a newer session's result is not beaten by it.
    const status = chosen
      ? buildPathwayStatus({ payload: pathway ? { ...chosen.payload, pathway } : chosen.payload, episode, onDate: today, noteInEpisode: true })
      : null;
    const gates = status?.gates ?? null;
    const summary = gates ? goalSummary(gates) : null;
    const def = pathway ? phaseDef(pathway.kind, pathway.phase) : null;
    const tiles = pathway && gates ? keyTiles(pathway.kind, pathway.phase, gates.ctx) : [];
    const reminders = pathway
      ? pathwayReminders({ pathway, episode, today }).filter((r) => daysUntil(r, today) <= 7)
      : [];
    const participation = latestParticipation(episode);
    const restrictions = [...openLimits(pathway).map((l) => limitLine(l, today)), chosen?.payload.treatment.loadManagement?.restrictions?.trim()].filter(Boolean).join(' · ') || null;

    return {
      profile,
      pathway,
      latestNoteId: pathwayNote?.id ?? chosen?.note.note.id ?? null,
      // The report as things stand: the newest completed visit on the pathway (a session counts).
      reportNoteId: [...episode].reverse().find((e) => e.note.noteMode === 'session' || e.note.assessmentPayload?.pathway)?.note.id ?? null,
      summary,
      def,
      tiles,
      reminders,
      participation,
      restrictions,
    };
  }, [sportsOn, patient.athleteProfile, notes, activeEnrollmentId, visitDates, today, timezone]);

  if (!derived) return null;

  const { profile, pathway, latestNoteId, reportNoteId, summary, def, tiles, reminders, participation, restrictions } = derived;
  const reinjured = reinjuryLine(pathway);
  const identity = identitySegments(profile, pathway, today);

  return (
    <section
      aria-label="Athlete summary"
      data-testid="athlete-card"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs space-y-3"
    >
      {/* Identity + target event */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-semibold text-[var(--ink)]" data-testid="athlete-identity">
            {identity.join(' · ')}
          </p>
          {profile?.targetEvent?.name && (
            <p className="text-xs text-[var(--muted)]">
              Target: {profile.targetEvent.name}
              {profile.targetEvent.date ? ` (${formatDateDMOrYear(profile.targetEvent.date)})` : ''}
            </p>
          )}
        </div>
        {reportNoteId && pathway && (
          <Link
            to="/patients/$patientId/notes/$noteId/acl-report"
            params={{ patientId: patient.id, noteId: reportNoteId }}
            search={{ from: backTo }}
            className={linkChip}
          >
            Report
          </Link>
        )}
        {latestNoteId && (
          <Link
            to="/patients/$patientId/notes/$noteId"
            params={{ patientId: patient.id, noteId: latestNoteId }}
            search={{ from: backTo }}
            className={linkChip}
          >
            {pathway ? `Open phase ${pathway.phase} note` : 'Open latest assessment'}
          </Link>
        )}
      </div>

      {/* Participation & due reminders */}
      {pathway?.clearance && (
        <p className="text-xs text-[var(--ink)]" data-testid="athlete-clearance">
          <span className="font-medium text-[var(--muted)]">Return to sport: </span>
          {clearanceOutcomeLabel(pathway.clearance.outcome)}
          {pathway.clearance.level ? ` · ${clearanceLevelLabel(pathway.clearance.level).toLowerCase()}` : ''}
          {pathway.clearance.limits ? ` · limits: ${pathway.clearance.limits}` : ''}
          {pathway.clearance.reviewOn ? ` · ${pathway.clearance.outcome === 'not_yet' ? 'test again' : 'review'} ${formatDateDMOrYear(pathway.clearance.reviewOn)}` : ''}
        </p>
      )}
      {reinjured && <p className="text-xs font-medium text-[var(--ink)]" data-testid="athlete-reinjury">{reinjured}</p>}
      {(participation || reminders.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="athlete-status-strip">
          {participation && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--paper)] px-2.5 py-0.5 font-medium text-[var(--ink)]">
              <span className={`h-2 w-2 rounded-full ${PARTICIPATION_DOT[participation.status]}`} aria-hidden="true" />
              {PARTICIPATION_LABELS[participation.status]}
            </span>
          )}
          {reminders.map((r) => {
            const overdue = daysUntil(r, today) <= 0;
            return (
              <span
                key={`${r.kind}-${r.dueOn}-${r.label}`}
                className={`rounded-full px-2.5 py-0.5 font-medium ${
                  overdue
                    ? 'border border-transparent bg-[var(--amber-light)] text-[var(--amber-strong)]'
                    : 'border border-[var(--border)] bg-[var(--paper)] text-[var(--muted)]'
                }`}
              >
                {r.label}
              </span>
            );
          })}
        </div>
      )}

      {/* Phase stepper + goals */}
      {pathway && def && (
        <div className="space-y-1.5" data-testid="athlete-stepper">
          {/* Phone compact stepper */}
          <p className="text-xs font-semibold text-[var(--teal-strong)] sm:hidden">
            {pathway.phase === 0 ? 'Pre-op' : `Phase ${pathway.phase} · ${def.name}`}
            {summary ? ` · ${summary.met}/${summary.total} ${summary.noun}` : ''}
          </p>
          {/* Desktop full stepper */}
          <ol className="hidden sm:flex flex-wrap items-center gap-1 text-xs">
            {BASE_PHASES.filter((p) => !(p.phase === 0 && pathway.kind === 'nonop')).map((p, idx) => {
              const active = p.phase === pathway.phase;
              const done = p.phase < pathway.phase;
              return (
                <li key={p.phase} className="flex items-center gap-1">
                  {idx > 0 && <span className="text-[var(--border)]" aria-hidden="true">—</span>}
                  <span
                    aria-current={active ? 'step' : undefined}
                    className={
                      active
                        ? 'rounded-full bg-[var(--teal)] px-2.5 py-0.5 font-semibold text-white'
                        : done
                          ? 'px-1.5 py-0.5 font-medium text-[var(--teal-strong)]'
                          : 'px-1.5 py-0.5 text-[var(--muted)]'
                    }
                  >
                    {active ? (p.phase === 0 ? 'Pre-op' : `${p.phase} ${p.name}`) : p.phase === 0 ? 'Pre-op' : p.phase}
                  </span>
                </li>
              );
            })}
          </ol>
          {summary && (
            <p className="text-xs text-[var(--muted)]" data-testid="athlete-phase-summary">
              {summary.text}
            </p>
          )}
        </div>
      )}

      {/* Key tiles (2x2 on phone, 4 across on desktop) */}
      {tiles.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="athlete-tiles">
          {tiles.map((t, i) => {
            const tileDef = def?.tiles[i];
            const main = formatTileMain(t, tileDef);
            const sub = formatTileSub(t, tileDef);
            return (
              <div
                key={`${t.measureId}-${i}`}
                className="rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3 py-2"
              >
                <div className="truncate text-[11px] font-medium text-[var(--muted)]">{t.label}</div>
                <div className="mt-0.5 font-num text-sm font-semibold text-[var(--ink)]">{main}</div>
                {sub && <div className="truncate text-[11px] text-[var(--muted)]">{sub}</div>}
              </div>
            );
          })}
        </div>
      )}

      {/* Restrictions / limits */}
      {restrictions && (
        <p className="text-xs text-[var(--ink)]" data-testid="athlete-limits">
          <span className="font-medium text-[var(--muted)]">Limits: </span>
          {restrictions}
        </p>
      )}
    </section>
  );
}
