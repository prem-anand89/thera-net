# FM Module Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the FM tab follow the FM therapist's workflow:
- Exact durations, plus an optional first episode.
- MoVe recorded before palpation.
- A clean, palpation-only grid.
- A short hypothesis section.
- Re-check that runs tissue first, then movement.
- The outcome at the next treatment.

**Architecture:**
- All data stays in the note's JSON payload (`chiefComplaint`, `modules.fm`); there is no migration.
- Pure rules live in `src/domain/fm/*` and `src/domain/assessment/*`, with unit tests.
- Cards in `src/features/patients/assessment/fm/*` render them, with RTL tests.
- One commit per task, on `main`.

**Tech Stack:** React + TypeScript, Tailwind, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-fm-redesign-design.md` (read it first; section letters A–H are referenced below).

## Global Constraints

- Every `<button>` has an explicit `type`; prefer `<Button type="button">` from `@/components/Button`.
- Never type `₹` or call `formatINR`; no new India-only surface.
- No database migration. New fields are optional. Older notes must read and print unchanged.
- Stage explicit paths only (never `git add -A`). Commit on `main`, and end each message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before each commit: `npm run typecheck && npm run lint && npm run test`. Also run `npm run build` on tasks 2, 3, 7 and 8 (shared components) and at the end.
- Update `FEATURES_AND_SCHEMA.md` in the same commit as any behaviour or data change (FM section and Chief complaint section).
- Copy is plain English and matches the spec's wording exactly where the spec quotes it.

## Review Focus

1. **Older note with only a band `since`** (no `sinceExact`): the number field shows the band greyed, and nothing is written until a number is typed. Test in Task 2.
2. **Older FM note with `moVe[].pair` and no `plane`**: it shows the converted plane and prints it, and saving without touching the row does not drop it. Test in Task 6.
3. **Two concurrent complaints on the same segment, different sides**: two Card 1 boxes, each editing only its own complaint. Test in Task 3.
4. **Unticking ✓ on a point that has an after-grade**: Undo restores both `treated` and `post`. Test in Task 4.
5. **`to` not greater than `n`** (typed 20 then "to 15", or `to` cleared): it stores no `to` and never saves an inverted range. Test in Task 1.

---

### Task 1: Duration domain (range, first episode, text)

**Files:**
- Modify: `src/domain/assessment/payload.ts` (`SecondaryComplaintV14`, `ChiefComplaintV14`)
- Modify: `src/domain/assessment/sentences/secondary.ts` (`sinceExactText`)
- Modify: `src/domain/assessment/sentences/chiefComplaint.ts` (HPI first-episode clause)
- Modify: `src/domain/assessment/complaintSiteEdit.ts` (`promoteAreaToPrimary` copies `firstEpisode`)
- Modify: `src/domain/assessment/upcast.ts` only if it strips unknown complaint keys (check first)
- Create: `src/domain/assessment/duration.ts`
- Test: `src/domain/assessment/duration.test.ts`, extend `sentences/complaintSite.test.ts`

**Interfaces (produces):**
```ts
export type ExactDuration = { n: number; unit: SinceUnit; to?: number };
// payload: sinceExact?: ExactDuration (both complaint types); firstEpisode?: ExactDuration (both);
//          SecondaryComplaintV14.pattern?: 'Constant' | 'Intermittent'
export function normalizeDuration(d: { n?: number; unit: SinceUnit; to?: number } | null): ExactDuration | null; // n>0 else null; drops to unless to>n
export function sinceExactText(n?: number, unit?: SinceUnit | string, to?: number): string; // "15–20 years", "1 week"
export function durationText(d: ExactDuration | undefined): string; // wraps sinceExactText
```

- [ ] **Step 1: Write the failing tests** (`duration.test.ts`):
  - `normalizeDuration({n:15,unit:'years',to:20})` returns it.
  - `{n:20,unit:'years',to:15}` returns `{n:20,unit:'years'}`.
  - `{n:0,unit:'weeks'}` returns `null`.
  - `durationText({n:15,unit:'years',to:20}) === '15–20 years'`.
  - `durationText({n:1,unit:'weeks'}) === '1 week'`.
  - HPI test: a chief complaint with `episodePattern:'Recurrent'`, `firstEpisode:{n:3,unit:'years'}` contains `first episode 3 years ago`.
  - `promoteAreaToPrimary` test: the moved secondary keeps `firstEpisode`.
- [ ] **Step 2: Run** `npx vitest run src/domain/assessment`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the types and functions above.
  - The band stays derived from `n` by `bandFromExact` wherever `sinceExact` is written.
  - The HPI clause is only added when `firstEpisode` is present.
- [ ] **Step 4: Run** `npx vitest run src/domain/assessment`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(assessment): exact duration with range and first episode (domain)`.

### Task 2: Shared duration input and Core Chief complaint / secondary complaints

**Files:**
- Create: `src/features/patients/assessment/DurationInput.tsx`, `DurationInput.test.tsx`
- Modify: `src/features/patients/assessment/ChiefComplaintSection.tsx` (Since at ~1041–1135 and the secondary row at ~1880; remove the `SINCE_BANDS` chips and the "+ Exact" toggle)
- Modify: `FEATURES_AND_SCHEMA.md`

**Interfaces:**
- Consumes: `ExactDuration`, `normalizeDuration` (Task 1).
- Produces:
```ts
export function DurationInput(props: {
  label: string;            // aria prefix, e.g. "Since", "GE duration"
  value?: ExactDuration;
  legacyBand?: string;      // shown greyed as placeholder (e.g. "3–6" + unit "months") when value is absent
  readOnly?: boolean;
  compact?: boolean;        // Card 1 table cell
  onChange: (d: ExactDuration | null) => void;
}): JSX.Element
export function bandPlaceholder(band: SinceBand | undefined): { n: string; unit: SinceUnit } | null; // '3-6 months' -> {n:'3–6',unit:'months'}; '<1 week' -> {n:'<1',unit:'weeks'}; 'Years' -> {n:'',unit:'years'}
```

**UI requirements:**
- Fields: a number input, a unit select, and a quiet "+ to" link that reveals a second number.
- Writes go through `onChange(normalizeDuration(...))`.
- The caller sets `since: bandFromExact(n, unit)` along with `sinceExact`, and clears `sinceDerivedFrom` as today.

**First started** (chief complaint), on the **same line as Since**, right of the current duration (no separate row; wraps on phone):
- Hidden when `episodePattern === 'First'`.
- Shown as "First started" + a `DurationInput` (label "First started") + "ago" when Recurrent or Chronic.
- A quiet "+ first started" link when the Episode is unanswered.

**Secondary complaint rows:**
- `DurationInput` for since.
- Always the quiet "+ first started" link, at the end of the Since line.

**Behaviour kept as today:** a derived since (from the injury or surgery date) keeps its read-only readout.

- [ ] **Step 1: Failing tests** (`DurationInput.test.tsx`):
  - Typing `10` with unit `days` calls `onChange({n:10,unit:'days'})`.
  - "+ to" then `20` after `15 years` calls with `{n:15,unit:'years',to:20}`.
  - With `legacyBand='3-6 months'` and no value, the number input has `placeholder` `3–6`, the unit shows `months`, and no `onChange` fires on render.
  - Clearing the number calls `onChange(null)`.
- [ ] **Step 2: Run** `npx vitest run src/features/patients/assessment/DurationInput.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `DurationInput` and `bandPlaceholder`, then wire them into `ChiefComplaintSection`.
- [ ] **Step 4: Run** the full checks plus `npm run build`. Fix any existing `ChiefComplaintSection` tests that clicked band chips by switching them to typing a number.
- [ ] **Step 5: Commit** `feat(assessment): Since as number + unit with range and first episode`.

### Task 3: FM Card 1 (duration, Rec/Con, now / max, same-segment fix)

**Files:**
- Modify: `src/domain/assessment/complaintAreas.ts` (`FmSeedRow` + `fmSegmentsForComplaint`)
- Modify: `src/domain/fm/fmBridge.ts`
- Modify: `src/features/patients/assessment/fm/FmSegmentsCard.tsx`
- Test: `src/domain/fm/fm.test.ts`, `src/features/patients/assessment/fm/FmSegmentsCard.test.tsx`

**Interfaces:**
- Consumes: `DurationInput`, `bandPlaceholder` (Task 2); `ExactDuration` (Task 1).
- Produces / changes:
```ts
// FmSeedRow: + complaintId?: string  (secondary's id; dedupe key for PaConc = segment|side|complaintId)
// FmSegmentRow: complaintId set from the seed (no more .find by segment); key includes complaintId for PaConc
// FmSegmentRow: + firstEpisode?: ExactDuration; + episodePattern?: string (primary only)
export function setRowDuration(p, row, d: ExactDuration | null): AssessmentPayloadV14; // writes since band + sinceExact (with to)
export function setRowFirstEpisode(p, row, d: ExactDuration | null): AssessmentPayloadV14;
export function setGroupRecCon(p, g: FmComplaintGroup, v: 'Rec' | 'Con' | null): AssessmentPayloadV14; // SiPa -> painProfile.pattern; PaConc -> secondary.pattern
export function setGroupPainMax(p, g: FmComplaintGroup, v: number | null): AssessmentPayloadV14;   // SiPa -> painProfile.nrs.worst
// FmComplaintGroup: + painMax?: number; recCon read for PaConc from secondary.pattern
```
`patchRowComplaint` and `setRowSide` target the secondary by `row.complaintId`.

**Card 1 UI changes:**
- **Since:** a compact `DurationInput` with `legacyBand`. The "recorded:" line is removed.
- **First started:** a small line under Since ("1st: [n] [unit]"), following the same visibility rules as Task 2.
- **Rec/Con:** a ghost select (Rec / Con / Not set).
- **Pain (primary):** two `ScoreInput`s, "now / max", with the head label `Pain now / max`.
- **Phone layout:** shows the same fields.
- **Unchanged:** Int rows keep their own VRS; derived durations stay read-only.

- [ ] **Step 1: Failing tests:**
  - Domain: two secondaries on `knee` (`side` Left and Right) produce two PaConc groups.
  - Domain: `setRowDuration` on the Right group's row changes only that secondary.
  - Domain: `setGroupRecCon` on PaConc writes `pattern:'Constant'`.
  - Domain: `setGroupPainMax` writes `nrs.worst`.
  - Card: no `fm-duration-band` test id exists, and the number input shows placeholder `3–6` for `since:'3-6 months'`.
  - Card: the Rec/Con select changes `painProfile.pattern`.
- [ ] **Step 2: Run** `npx vitest run src/domain/fm src/features/patients/assessment/fm/FmSegmentsCard.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full checks plus `npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fm): Card 1 exact duration, first episode, editable Rec/Con, pain now/max; fix same-segment concurrent complaints`.

### Task 4: Grid cell display and Undo on unticking ✓

**Files:**
- Modify: `src/features/patients/assessment/fm/FmPvGrid.tsx` (cell at ~94–112)
- Modify: `src/features/patients/assessment/fm/PvPopover.tsx` (✓ toggle)
- Test: `FmPvGrid.test.tsx`

**Behaviour (spec D):**
- The centre shows `cell.grade`, and the cell colour follows `gradeTone(cell.grade)`.
- When `post` is set, a small bottom-right `{post}` (the bare grade, **no arrow**) in `text-[var(--moss-strong)]`.
- ✓ stays at the top right.
- Unticking a treated cell calls `notifyRemove('… treated mark', undo)`, where Undo restores the cell's `treated` and `post`. Add a domain helper if useful: `restoreCell(fm, before: FmCell)` in `fmGrid.ts`.

- [ ] **Step 1: Failing tests:**
  - A cell `{grade:'3', post:'1', treated:true}` shows `3` as the main text and `1` in the corner (no `→` anywhere in the cell), with the colour class of grade 3.
  - Unticking in the popover, then clicking Undo, restores `post:'1'`.
- [ ] **Step 2: Run** `npx vitest run src/features/patients/assessment/fm/FmPvGrid.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fm): grid shows the before grade in the centre, after-grade in the corner; Undo on untick`.

### Task 5: Hypothesis & sequence cleanup

**Files:**
- Modify: `src/features/patients/assessment/fm/FmSequenceCard.tsx`
- Modify: `src/domain/fm/fmSequence.ts`
- Test: `FmSequenceCard.test.tsx`, `src/domain/fm/fm.test.ts`

**Interfaces (produces):**
```ts
export function treatedFromGrid(cells: readonly FmCell[]): FmSeqPoint[]; // treated && grade, grid order (FM_SEGMENTS, Right first, FM_PLANES)
export const useTreatedFromGrid = (fm: FmModuleV1 | undefined): FmModuleV1; // addToSequence(fm, treatedFromGrid(...))
```

**Layout (spec E):**
- **Line 1:** the label, with "Last visit: …" small beneath. Right-aligned: the label `Direction` and the buttons `Ascending` and `Descending`, which keep their current toggle logic.
- **Removed:** the "Suggested … Use it" banner, the "from the planned sequence…" line, and the `hypothesisReason` text.
- **Patterns row:** a `Patterns` label plus the existing chips.
- **Steps:**
  - Show the number, segment, side and plane, plus the ✓.
  - No grade badge and no "not graded" text.
  - An ungraded step gets `border-dashed border-[var(--amber)]` and the title "Not graded yet — grade it in the grid".
  - `‹ › ✕` use `text-[var(--muted)]/75` (no raw hex; /75 keeps about 4.5:1 contrast on white).
  - Unticking ✓ gets the same Undo as Task 4.

**Buttons and toggles:**
- **"Use treated from Grid (N)":** shown only when `seq` is empty and N ≥ 1.
- **"Apply top findings":** shown only when `candidates.length === 0 && canTop`.
- **"+ Add point":** first lists graded grid points not already in the sequence as chips, with the existing three selects below a "Other point" toggle.
- **"+ Reasoning note":** a link toggle that opens when `fm.reasoning` exists. It replaces the `<details>` box.

- [ ] **Step 1: Failing tests:**
  - With no sequence and two treated cells, the "Use treated from Grid (2)" button appears, and clicking it sets `sequence` in grid order.
  - With a sequence present, no element has the text "Suggested".
  - A step shows no grade badge.
  - The "Apply top findings" button is absent when a pattern exists.
  - The Direction group has the label "Direction".
- [ ] **Step 2: Run** `npx vitest run src/features/patients/assessment/fm/FmSequenceCard.test.tsx src/domain/fm`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fm): simpler Hypothesis & sequence card`.

### Task 6: MoVe domain (plane, suggestions, plane table)

**Files:**
- Modify: `src/domain/fm/fmPayload.ts`:
  - `FmMoVe` gains `plane?: FmPlane`.
  - `FmModuleV1` gains `postVrs?: number` and `sinceLast?: 'Better' | 'Same' | 'Worse'`.
  - `cleanFm` keeps them (`postVrs` 0–10), reads `pair` and converts it to `plane` when `plane` is absent, and stops writing `pair`.
- Rewrite: `src/domain/fm/fmMoVe.ts`
- Create: `src/domain/fm/fmMovePlanes.ts`
- Test: `src/domain/fm/fmMoVe.test.ts` (new)

**Interfaces (produces):**
```ts
export const PAIR_TO_PLANE: Record<FmMovePair, FmPlane> = { 'An-Me': 'AM', 'Re-La': 'RL', 'Re-Me': 'RM', 'An-La': 'AL' };
export const PLANE_LABEL: Partial<Record<FmPlane, string>> = { AM: 'An-Me', RL: 'Re-La', RM: 'Re-Me', AL: 'An-La' }; // display name for diagonals
export interface MoVeRow { key: string; segment: FmSegment; side?: FmRowSide; movement: string; plane?: FmPlane; pre?: number; post?: number }
export function moVeRows(p): MoVeRow[];                       // the stored list only, in stored order
export interface MoVeSuggestion { segment: FmSegment; side?: FmRowSide; movement: string; source: 'card1' | 'objective' | 'lastVisit' }
export function moVeSuggestions(p, earlier: readonly EarlierVisit[]): MoVeSuggestion[]; // deduped against each other and against stored rows (moVeKey)
export function setMoVe(fm, row: Pick<MoVeRow,'segment'|'side'|'movement'>, patch: { pre?: number|null; post?: number|null; plane?: FmPlane|null }): FmModuleV1;
export function addMoVe(fm, m: { segment; side?; movement; plane? }): FmModuleV1;  // unchanged semantics
export function addMoVes(fm, list: readonly MoVeSuggestion[]): FmModuleV1;
export const removeMoVe: (fm, key: string) => FmModuleV1;  // unchanged
export function suggestPlane(segment: FmSegment, movement: string): FmPlane | undefined; // fmMovePlanes.ts
```

**`moVeSuggestions` sources (spec C):**
- **Card 1:** painful movements under each `fmComplaintGroups` main segment and side.
- **Objective:**
  - `rom` with `painful || full === false`.
  - `specialTests` with `result === 'Positive'`.
  - `neurodynamics` whose `value` matches `/pos/i`.
  - The segment comes from the row's `region` (the first `COMPLAINT_AREAS` entry with that region; skip when none), falling back to the primary main segment. The side maps `R` to Right and `L` to Left.
- **Last visit:** the latest earlier visit with `fm.moVe`. These are only offered on a session note; the caller passes an empty `earlier` otherwise.

**`suggestPlane` (owner-approved 2026-12-04):**
- An explicit table keyed by segment, then movement. There is no global fallback: a segment or movement not listed returns `undefined`.
- Matching is case-insensitive substring. Specific terms are checked **before** generic ones: `plantarflexion`, `dorsiflexion`, `side flexion|side-bend|lateral flexion` come before `flexion`; `internal rotation` and `external rotation` before `rotation`.

| Segment | Movement → plane |
|---|---|
| CP1–3, CL, TH, LU | flexion → An · extension → Re · side flexion / side-bend / lateral flexion → La · rotation → none |
| SC, HU, CX | flexion → An · extension → Re · abduction → La · adduction → Me · internal rotation → Ir · external rotation → Er |
| CU | flexion → An · extension → Re · pronation → Ir · supination → Er |
| CA | flexion → An · extension → Re · radial deviation → La · ulnar deviation → Me |
| GE | flexion → Re · extension → An |
| TA | dorsiflexion → An · plantarflexion → Re · inversion → Ir · eversion → Er |

Add a file header comment: `Owner-approved plane table (2026-12-04)`.

- [ ] **Step 1: Failing tests:**
  - `cleanFm({moVe:[{segment:'GE',movement:'Squat',pair:'Re-La'}]})` gives `plane:'RL'` and no `pair`.
  - `moVeRows` no longer includes Card 1 movements that were not stored.
  - `moVeSuggestions` includes the Card 1 aggravating "Stairs" under GE, a painful ROM "Knee flexion" R as GE Right, and a positive test, and excludes a negative test.
  - Suggestions dedupe against a stored row of the same key.
  - `suggestPlane('GE','Knee flexion') === 'Re'`.
  - `suggestPlane('CX','Hip flexion') === 'An'`.
  - `suggestPlane('GE','Squat') === undefined`.
  - `suggestPlane('TA','Plantarflexion') === 'Re'` (not An).
  - `suggestPlane('LU','Rotation') === undefined`.
  - `suggestPlane('PE','Flexion') === undefined` (segment not listed).
  - Legacy read path: `fmPrintBlock(readFm({modules:{fm:{version:'1.0',moVe:[{segment:'GE',movement:'Squat',pair:'Re-La'}]}}}))!.moVe[0]` contains `(Re-La)`. `readFm` already runs `cleanFm`, so locked older notes convert on read with no extra code.
- [ ] **Step 2: Run** `npx vitest run src/domain/fm`. Expected: FAIL.
- [ ] **Step 3: Implement.** Update `fmPrint.moVeLine` to print `(plane label)` after the movement, "GE R Knee flexion (Re): 6 → 2", and drop the pair prefix. Update its existing tests.
- [ ] **Step 4: Run** the full checks. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fm): MoVe rows with FM plane, suggestions from Card 1, Objective and last visit`.

### Task 7: MoVe card (new Card 3) and renumbering

**Files:**
- Create: `src/features/patients/assessment/fm/FmMoVeListCard.tsx`, `FmMoVeListCard.test.tsx`
- Modify: `FmWorkspace.tsx`:
  - The `CARDS` jump bar becomes: 1 Segments, 2 History, 3 MoVe, 4 Grid, 5 Sequence, 6 Re-check.
  - Render the new card between History and the grid.
  - Pass `earlier` only when `visitKind === 'session'`.
- Modify: the `FmCardHeader number` props in `FmPvGrid` (4), `FmSequenceCard` (5) and `FmMoVeCard` (6).
- Modify: `FEATURES_AND_SCHEMA.md`

**Interfaces:**
- Consumes: `moVeRows`, `moVeSuggestions`, `addMoVe`, `addMoVes`, `setMoVe`, `removeMoVe`, `suggestPlane`, `PLANE_LABEL` (Task 6).
- Produces: `FmMoVeListCard({ payload, onChange, readOnly, earlier })`, with `id="fm-card-movelist"` and `data-testid="fm-card-movelist"`.

**UI (spec C):**
- **Suggestion chips, by source:** labelled "From Card 1:", "From Objective:", and "From last visit:" (with "+ Add all N").
- **Table:** Segment+Side | Movement / test | FM plane | Pre 0–10 | ✕.
- **Plane cell:**
  - A ghost select listing the 10 planes, with diagonals shown via `PLANE_LABEL`.
  - When there is no plane and `suggestPlane` returns one, a dashed chip "Suggest: Re" sets it with one tap.
- **Pre:** a `ScoreInput` that starts empty.
- **"+ Add test":** the segment select (Card 1 segments, or all `FM_SEGMENTS` when there are none), a side select (R / L / —), free text, and Add.
- **✕:** removes the row with Undo.

- [ ] **Step 1: Failing tests:**
  - A chip "Knee flexion R" appears from Objective, and clicking it adds a row.
  - The Pre input is empty.
  - "Suggest: Re" sets the plane to `Re`.
  - The jump bar shows "3 MoVe".
- [ ] **Step 2: Run** `npx vitest run src/features/patients/assessment/fm`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full checks plus `npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fm): MoVe card before the grid`.

### Task 8: Re-check card rebuild

**Files:**
- Modify: `src/features/patients/assessment/fm/FmMoVeCard.tsx` (title "Re-check", hint "Tissue first, then movement")
- Modify: `src/domain/fm/fmMoVe.ts` (add `setPostVrs`)
- Modify: `src/domain/fm/fmPrint.ts`
- Test: `FmMoVeCard.test.tsx`, `src/domain/fm/fm.test.ts`
- Modify: `FEATURES_AND_SCHEMA.md`

**Interfaces (produces):**
```ts
export function recheckOrder(fm: FmModuleV1 | undefined): FmCell[]; // treated&&graded cells: sequence order first, then the rest in grid order (fmGrid.ts)
export function setPostVrs(fm, v: number | null): FmModuleV1;      // fmMoVe.ts, clamps 0–10
```

**Order (spec F):**
1. **Palpatory re-check:** `recheckOrder`, numbered by sequence position. Unticking from here is not offered.
2. **MoVe re-test table:**
   - Columns: Segment | Movement / test | Plane | Pre (read-only) | Post `ScoreInput` | Change, using the existing `moVeChange` colours.
   - With no rows: "No movement tests yet — add them in Card 3 (MoVe)."
3. **Response:**
   - The `SegmentedChoice` as today, with the "same field as in Intervention" text removed.
   - Then "Overall pain after (optional)": `{cc.painProfile.nrs.current} →` (only when defined), a `ScoreInput`, and `/10`.
4. **Notes:** a "+ Add aftercare / next-visit note" link toggle that opens when `fm.notes` exists.

**Print (spec H):**
- `fmPrintBlock` returns a block when only `notes` or `reasoning` exist.
- It adds `overallPain?: string` ("4 → 2", or "→ 2" without a pre) and `sinceLast?: string`.
- The `printModel.ts` consumer at ~945 renders both lines.

- [ ] **Step 1: Failing tests:**
  - `recheckOrder` with sequence [TA, GE] and treated GE, TA, CX gives [TA, GE, CX].
  - `fmPrintBlock({version:'1.0', notes:'Ice'})` is not null.
  - The card's "Palpatory re-check" heading comes before the "MoVe re-test" heading in DOM order.
  - Typing Post `2` on a row with Pre `6` shows `−4`.
  - The text "same field as in Intervention" is absent.
- [ ] **Step 2: Run** `npx vitest run src/features/patients/assessment/fm/FmMoVeCard.test.tsx src/domain/fm`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the full checks plus `npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(fm): Re-check runs palpation first, then MoVe re-test, response and overall pain`.

### Task 9: Outcome at the next treatment

**Files:**
- Create: `src/features/patients/assessment/fm/FmLastTreatment.tsx`, `FmLastTreatment.test.tsx`
- Modify: `src/domain/fm/fmHistory.ts` or `fmPrint.ts` (summary helper)
- Modify: `FmWorkspace.tsx` (render at the top when `visitKind === 'session'` and an earlier visit has FM treatment)
- Modify: `FEATURES_AND_SCHEMA.md`

**Interfaces:**
- Consumes: `EarlierVisit`; `hypothesisLabel`; `moVeLine` (Task 6); `fm.sinceLast` (Task 6).
- Produces:
```ts
export function lastTreatmentSummary(earlier: readonly EarlierVisit[]): { date: string; hypothesis: string | null; treated: string[]; moVe: string[] } | null; // latest visit with a treated cell; treated like "GE R Re"; moVe only rows with pre and post
export function setSinceLast(fm, v: 'Better' | 'Same' | 'Worse' | null): FmModuleV1;
```

**UI (spec G):**
- The title "Last FM treatment · {date}", formatted with the clinic-timezone date formatter the grid already uses for "Today · 3 Dec".
- One summary line.
- "Since that treatment": Better / Same / Worse through `SegmentedChoice`, writing `fm.sinceLast` on today's note.

- [ ] **Step 1: Failing tests:**
  - `lastTreatmentSummary` picks the latest visit with a treated cell.
  - The component renders "Since that treatment", and clicking Better sets `sinceLast:'Better'`.
  - Nothing renders on an assessment note.
- [ ] **Step 2: Run** `npx vitest run src/features/patients/assessment/fm/FmLastTreatment.test.tsx src/domain/fm`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npm run lint && npm run test && npm run build`. Expected: all PASS.
- [ ] **Step 5: Commit** `feat(fm): outcome since the last FM treatment on session notes`.

### Finish

- [ ] Do one whole-branch review against the spec, on Opus.
- [ ] Do one batched fix pass.
- [ ] Remove this plan's pointer section from `~/.claude/plans/calm-nibbling-stroustrup.md` once every task has shipped.
