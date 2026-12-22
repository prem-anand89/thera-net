import { Button } from '@/components/Button';
import type { Exercise } from '@/domain/hep';
import { normalizeExerciseName } from '@/domain/assessment/exerciseName';
import { fillEmptyDose, libraryDoseFor } from '@/domain/assessment/libraryDose';
import { matchLibraryExercise } from '@/domain/assessment/patientSummary';
import type { ExerciseLineV14 } from '@/domain/assessment/payload';
import { EXERCISE_PRESETS } from '@/domain/assessment/treatmentFields';
import {
  assessmentInputCls,
  ChipButton,
  noSpinnerCls,
  revealChipCls,
} from './AssessmentControls';
import { ExerciseNameTypeahead } from './ExerciseNameTypeahead';

const HOME_FREQUENCIES = ['Daily', '2x/day', 'EOD', 'PRN'] as const;
const HOME_FREQUENCY_FULL: Readonly<Record<(typeof HOME_FREQUENCIES)[number], string>> = {
  Daily: 'Daily',
  '2x/day': 'Twice a day',
  EOD: 'Every other day',
  PRN: 'As needed',
};

const COMPACT_NUM_INPUT_CLS = `rounded-lg border border-[var(--border)] bg-[var(--surface)] !px-2 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]/75 focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:bg-[var(--paper)] disabled:opacity-70 ${noSpinnerCls} font-num !w-[4.5rem] text-center tabular-nums`;

const COMPACT_LOAD_INPUT_CLS =
  'w-full tab:!w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]/75 focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20 disabled:bg-[var(--paper)] disabled:opacity-70';

const CARD_LABEL_CLS = 'mb-1 block text-xs font-semibold text-[var(--muted)]';

export interface ExerciseCardProps {
  doseType: string;
  idx: number;
  line: ExerciseLineV14;
  readOnly: boolean;
  onProgram: { ids: ReadonlySet<string>; names: ReadonlySet<string> };
  exerciseNameSuggestions: string[];
  clinicLibrary: readonly Exercise[];
  homeMoreOpen: boolean;
  onOpenHomeMore: () => void;
  onPatch: (patch: Partial<ExerciseLineV14>) => void;
  onRemove: () => void;
}

export function ExerciseCard({
  doseType,
  idx,
  line,
  readOnly,
  onProgram,
  exerciseNameSuggestions,
  clinicLibrary,
  homeMoreOpen,
  onOpenHomeMore,
  onPatch,
  onRemove,
}: ExerciseCardProps) {
  const trimmedName = line.name.trim();
  const forHep = Boolean(line.home);
  const inProgram =
    (Boolean(line.exerciseId) && onProgram.ids.has(line.exerciseId!)) ||
    onProgram.names.has(normalizeExerciseName(line.name));
  const hepLabel = inProgram ? '✓ In program' : '✓ For HEP';

  return (
    <div
      data-testid={`exercise-line-${doseType}-${idx}`}
      className={`flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3 ${
        forHep ? 'border-l-[3px] border-l-[var(--teal)]' : ''
      }`}
    >
      {/* Main row: tab+ = single flex-wrap row (badge, Name, Sets/Reps/Hold/Load, Add to HEP, X);
          phone = Row 1 (badge, Name, X), Row 2 (Add to HEP), Row 3 (Sets/Reps/Hold fixed + Load) */}
      <div className="flex flex-wrap items-end gap-x-2 gap-y-2">
        <span
          data-testid={`exercise-badge-${doseType}-${idx}`}
          className={`order-1 mb-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums ${
            forHep
              ? 'border-[var(--teal)]/40 bg-[var(--teal-mist)] text-[var(--teal-strong)]'
              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
          }`}
        >
          {idx + 1}
        </span>

        <div className="order-2 min-w-0 flex-1 tab:min-w-[11rem] tab:max-w-sm">
          <ExerciseNameTypeahead
            id={`dose-ex-${doseType}-${idx}`}
            ariaLabel={`${doseType} exercise ${idx + 1} name`}
            value={line.name}
            disabled={readOnly}
            suggestions={exerciseNameSuggestions}
            onChange={(name) => onPatch({ name, exerciseId: undefined })}
            onPick={(name) => {
              // A library exercise brings its saved dose; numbers already typed stay.
              const lib = matchLibraryExercise({ name }, clinicLibrary);
              onPatch({
                name,
                exerciseId: lib?.id,
                ...(lib ? fillEmptyDose(line, libraryDoseFor(lib)) : {}),
              });
            }}
          />
        </div>

        {/* Dose fields: fixed widths, left-aligned, never stretched */}
        <div
          data-testid={`exercise-dose-fields-${doseType}-${idx}`}
          className="order-5 flex w-full flex-wrap items-end gap-2 tab:order-3 tab:w-auto"
        >
          <div className="shrink-0">
            <label htmlFor={`dose-sets-${doseType}-${idx}`} className={CARD_LABEL_CLS}>
              Sets
            </label>
            <input
              id={`dose-sets-${doseType}-${idx}`}
              type="number"
              min={1}
              inputMode="numeric"
              disabled={readOnly}
              aria-label={`${doseType} exercise ${idx + 1} sets`}
              value={line.sets ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const n = raw === '' ? undefined : Number(raw);
                onPatch({
                  sets: n !== undefined && Number.isFinite(n) ? n : undefined,
                });
              }}
              placeholder="3"
              className={COMPACT_NUM_INPUT_CLS}
            />
          </div>

          <div className="shrink-0">
            <label htmlFor={`dose-reps-${doseType}-${idx}`} className={CARD_LABEL_CLS}>
              Reps
            </label>
            <input
              id={`dose-reps-${doseType}-${idx}`}
              type="number"
              min={1}
              inputMode="numeric"
              disabled={readOnly}
              aria-label={`${doseType} exercise ${idx + 1} reps`}
              value={line.reps ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const n = raw === '' ? undefined : Number(raw);
                onPatch({
                  reps: n !== undefined && Number.isFinite(n) ? n : undefined,
                });
              }}
              placeholder="10"
              className={COMPACT_NUM_INPUT_CLS}
            />
          </div>

          <div className="shrink-0">
            <label htmlFor={`dose-hold-${doseType}-${idx}`} className={CARD_LABEL_CLS}>
              Hold (s)
            </label>
            <input
              id={`dose-hold-${doseType}-${idx}`}
              type="number"
              min={1}
              inputMode="numeric"
              disabled={readOnly}
              aria-label={`${doseType} exercise ${idx + 1} hold`}
              value={line.hold ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const n = raw === '' ? undefined : Number(raw);
                onPatch({
                  hold: n !== undefined && Number.isFinite(n) ? n : undefined,
                });
              }}
              placeholder="5"
              className={COMPACT_NUM_INPUT_CLS}
            />
          </div>

          <div className="min-w-[8rem] flex-1 tab:flex-none">
            <label htmlFor={`dose-load-${doseType}-${idx}`} className={CARD_LABEL_CLS}>
              Load
            </label>
            <input
              id={`dose-load-${doseType}-${idx}`}
              type="text"
              disabled={readOnly}
              aria-label={`${doseType} exercise ${idx + 1} load`}
              value={line.load ?? ''}
              onChange={(e) => onPatch({ load: e.target.value || undefined })}
              placeholder="e.g. 5 kg"
              className={COMPACT_LOAD_INPUT_CLS}
            />
          </div>
        </div>

        {!readOnly ? (
          <div className="order-4 flex w-full items-center tab:order-4 tab:w-auto tab:shrink-0">
            <Button
              type="button"
              aria-pressed={forHep}
              disabled={!trimmedName && !forHep}
              data-testid={`add-to-hep-${doseType}-${idx}`}
              onClick={() => onPatch({ home: forHep ? undefined : {} })}
              className={
                forHep
                  ? 'inline-flex min-h-8 items-center gap-1 rounded-full border border-[var(--teal)] bg-[var(--teal)] px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-[var(--teal-strong)] disabled:opacity-40'
                  : `${revealChipCls} min-h-8 bg-[var(--surface)] text-xs disabled:opacity-40`
              }
            >
              {forHep ? hepLabel : 'Add to HEP'}
            </Button>
          </div>
        ) : forHep ? (
          <div className="order-4 flex w-full items-center tab:order-4 tab:w-auto tab:shrink-0">
            <span
              data-testid={`hep-status-pill-${doseType}-${idx}`}
              className="inline-flex min-h-7 items-center rounded-full border border-[var(--teal)] bg-[var(--teal)] px-2.5 py-0.5 text-xs font-semibold text-white"
            >
              {hepLabel}
            </span>
          </div>
        ) : null}

        {!readOnly && (
          <Button
            type="button"
            aria-label={`Remove exercise ${idx + 1} from ${doseType}`}
            onClick={onRemove}
            className="order-3 inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-md px-1.5 text-xs text-[var(--muted)] hover:text-[var(--rust)] tab:order-5 tab:ml-auto"
          >
            ✕
          </Button>
        )}
      </div>

      {/* Quick fill presets (quiet row under Dose) */}
      {!readOnly && (
        <div
          data-testid={`exercise-presets-${doseType}${idx ? `-${idx}` : ''}`}
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="text-xs font-semibold text-[var(--muted)]">Quick fill</span>
          {EXERCISE_PRESETS.map((preset) => {
            const active =
              line.sets === preset.sets && line.reps === preset.reps && line.hold === preset.hold;
            return (
              <Button
                key={preset.label}
                type="button"
                aria-pressed={active}
                disabled={readOnly}
                onClick={() =>
                  onPatch({
                    sets: preset.sets,
                    reps: preset.reps,
                    hold: preset.hold,
                  })
                }
                className={`inline-flex min-h-7 items-center rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--teal)] bg-[var(--teal-mist)] text-[var(--teal-strong)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                }`}
              >
                {preset.label}
              </Button>
            );
          })}
        </div>
      )}

      {/* At home details (when marked for HEP) */}
      {forHep && (
        <div
          data-testid={`home-details-${doseType}-${idx}`}
          className="flex flex-col gap-2 border-t border-[var(--border)]/70 pt-2.5"
        >
          <span className="text-xs font-semibold text-[var(--muted)]">At home</span>
          <div className="grid grid-cols-1 gap-2 tab:grid-cols-[auto_1fr] tab:items-center">
            <div className="flex flex-wrap items-center gap-1.5">
              {HOME_FREQUENCIES.map((f) => (
                <ChipButton
                  key={f}
                  selected={line.home?.frequency === f}
                  disabled={readOnly}
                  title={HOME_FREQUENCY_FULL[f]}
                  ariaLabel={HOME_FREQUENCY_FULL[f]}
                  onClick={() =>
                    onPatch({
                      home: {
                        ...line.home,
                        frequency: line.home?.frequency === f ? undefined : f,
                      },
                    })
                  }
                >
                  {f}
                </ChipButton>
              ))}
              {line.home?.frequency && (
                <span
                  data-testid={`home-frequency-label-${doseType}-${idx}`}
                  className="text-xs text-[var(--muted)]"
                >
                  {line.home.frequency}: {HOME_FREQUENCY_FULL[line.home.frequency].toLowerCase()}
                </span>
              )}
            </div>
            <input
              type="text"
              disabled={readOnly}
              aria-label={`${doseType} exercise ${idx + 1} home cue`}
              value={line.home?.cue ?? ''}
              onChange={(e) => onPatch({ home: { ...line.home, cue: e.target.value } })}
              placeholder="Cue for the patient, e.g. keep the back flat"
              className={`${assessmentInputCls} bg-[var(--surface)]`}
            />
          </div>
          {line.home?.progression?.trim() || homeMoreOpen ? (
            <input
              type="text"
              disabled={readOnly}
              aria-label={`${doseType} exercise ${idx + 1} home progression`}
              value={line.home?.progression ?? ''}
              onChange={(e) => onPatch({ home: { ...line.home, progression: e.target.value } })}
              placeholder="Progression or regression"
              className={`${assessmentInputCls} bg-[var(--surface)]`}
            />
          ) : (
            !readOnly && (
              <div>
                <Button type="button" onClick={onOpenHomeMore} className={revealChipCls}>
                  + Progression
                </Button>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
