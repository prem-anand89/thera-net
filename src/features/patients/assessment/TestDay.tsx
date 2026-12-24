import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { lsiTargetFor } from '@/domain/sports/batteryPlan';
import { latestReading } from '@/domain/sports/episode';
import { testRowOf, writeTestRow, type EntryPlace } from '@/domain/sports/goalEntry';
import type { PathwayGates } from '@/domain/sports/pathwayStatus';
import { isStrengthMeasure } from '@/domain/sports/measures';
import type { PathwayRecord } from '@/domain/sports/pathway';
import type { RunnerTest } from '@/domain/sports/runner';
import type { FatigueProtocol, TestRow } from '@/domain/sports/types';
import { rememberedMeasuredBy } from './measuredBy';
import { rowHasData } from './TestRow';
import { TestRunner } from './TestRunner';

const keyOf = (t: { measureId: string; fatigued?: boolean }) => `${t.measureId}|${t.fatigued ? 'f' : 'r'}`;

/**
 * A test day: the runner over the tests still open, saving every entry into the note as it is typed, so leaving and
 * coming back continues where it stopped. The list is fixed when it opens; what gets done stays on it, ticked.
 */
export function TestDay({ queue: initial, startAt, payload, onChange, place, gates, pathway, results, onClose }: {
  queue: readonly RunnerTest[];
  startAt?: string;
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  place: EntryPlace;
  gates: PathwayGates;
  pathway: PathwayRecord;
  /** The goals and the Move on bar, shown at the end. */
  results: ReactNode;
  onClose: () => void;
}) {
  const [queue] = useState(initial);
  // Tool, unit or protocol chosen before the first number: nothing to save yet.
  const [drafts, setDrafts] = useState<Record<string, TestRow>>({});
  const [protocol, setProtocol] = useState<FatigueProtocol | undefined>(
    () => payload.objective.tests?.find((r) => r.fatigued && r.fatigueProtocol)?.fatigueProtocol,
  );

  function rowFor(t: RunnerTest): TestRow {
    const saved = testRowOf(payload, place, t.measureId, t.fatigued);
    if (rowHasData(saved)) return saved;
    const by = rememberedMeasuredBy();
    const last = isStrengthMeasure(t.measureId) ? latestReading(gates.ctx.episode, t.measureId) : null;
    return drafts[keyOf(t)] ?? {
      ...saved,
      // Strength is compared like with like: start from last time's tool and unit.
      ...(isStrengthMeasure(t.measureId) ? { tool: last?.tool ?? 'hhd', unit: last?.unit ?? saved.unit } : by ? { measuredBy: by } : {}),
    };
  }

  function changeRow(t: RunnerTest, next: TestRow) {
    const row = t.fatigued && protocol && !next.fatigueProtocol ? { ...next, fatigueProtocol: protocol } : next;
    setDrafts((d) => ({ ...d, [keyOf(t)]: row }));
    onChange((prev) => writeTestRow(prev, place, row));
  }

  return createPortal(
    <TestRunner
      queue={queue}
      startAt={Math.max(0, queue.findIndex((t) => keyOf(t) === startAt))}
      involved={gates.ctx.involved}
      rowFor={rowFor}
      onChangeRow={changeRow}
      targetText={(t) => lsiTargetFor(pathway.kind, pathway.phase, t.measureId, t.fatigued, pathway.lsiTarget)}
      protocol={protocol}
      onProtocol={setProtocol}
      results={results}
      onClose={onClose}
    />,
    document.body,
  );
}
