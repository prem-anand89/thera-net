# FM module redesign: duration, MoVe, grid, hypothesis, re-check, next-visit outcome

Date: 2026-12-04 · Owner-approved mockup: https://claude.ai/artifact/Wv4hcXuP3WbvxGmnhJfpGh (private)

## Why

The FM tab has to follow how a Fascial Manipulation therapist works through the official FM assessment chart:
**Data → MoVe → PaVe → Hypothesis (A / D) → Treatment → Re-check → Outcome (now and at the next treatment)**.
The FM tab today has four problems:
- It records Mo/Ve only after treatment, from named movements, with a mislabelled "plane pair".
- It shows durations as ranges that patients never actually say.
- It crowds the hypothesis with grades that are repeated elsewhere.
- It has no place for the outcome at the next treatment.

A therapist the owner showed the hypothesis section to found it confusing.

## Goals

1. **Durations** are recorded the way patients say them: an exact number and unit, or a real range such as "15–20 years". An optional first-episode duration is offered without making a first-time injury ask for the same duration twice.
2. **MoVe** (movement verification) happens **before** palpation, as a short list of the tests the therapist actually re-tests. It is re-tested after treatment with Post and Change.
3. **The PaVe grid** stays palpation-only. The before grade is the main reading.
4. **The hypothesis section** is short enough to read at a glance.
5. **The re-check** runs tissue first (palpation, in sequence order), then movement, then the response and overall pain.
6. **The next session note** asks how the patient has been since the last FM treatment.

## Non-goals

- MoVe cells inside the 20-column grid. The owner rejected this: the grid is for palpation only.
- A MoVe row for every grid segment. Only the tests the therapist adds get rows.
- Moving the hypothesis before palpation. The owner chose to keep it after.
- Any database migration. Everything lives in the note's JSON payload.

## Anti-goals

These would make the change a failure even if it technically works:
- Auto-filled numbers that look entered: a Pre score pre-filled from pain at rest, or a plane filled without a tap.
- A MoVe list flooded with every painful ROM row and every positive test.
- Losing data on older notes (range-only durations, `pair` values, after-grades).

## Constraints

- These CLAUDE.md rules apply: `<Button type>`, no `₹` / `formatINR`, the clinic timezone, docs updated in the same change, and `typecheck && lint && test && build`.
- Older notes must still read and print correctly. New fields are optional, and readers tolerate their absence.
- The owner works on `main`, in small commits, and stages explicit paths.

## Approaches considered (MoVe, the main choice)

| Approach | Trade-off | Decision |
|---|---|---|
| MoVe cells inside the PaVe grid (same 20 columns, one row per symptomatic segment) | Closest to the paper chart, but crowds the grid and mixes palpation with movement | Rejected by the owner |
| MoVe list above the grid: rows the therapist adds from suggestions, each with an optional FM plane tag and Pre 0–10; Post and Change in the re-check | Tight, matches "test the movements you'll re-test", keeps the grid clean | **Chosen** |
| Keep the current Card 5 (rows appear on their own from Card 1, Pre pre-filled from the VRS, `pair` tag) | No work, but it is post-treatment only and the pairs are mislabelled | Rejected |

## Decided design

### A. Duration: Core Chief complaint, concurrent complaints and FM Card 1

- **Inputs.** `since` becomes a **number + unit** input with a quiet "+ to" that reveals an upper number for a range ("15 to 20 years").
  - Applies to the chief complaint and to each concurrent complaint.
  - The six band chips are removed from the form.
- **Range band.** The `since` band is still stored, worked out from the lower number by `bandFromExact`, because hints and older readers use it.
- **Data.** `sinceExact` gains an optional `to?: number`, which must be greater than `n`; the unit is shared.
  - The text reads "15–20 years" (`sinceExactText` handles `to`).
- **Older notes with only a band** show the band greyed in the number field, e.g. `3–6` with `months`. The number counts as empty until typed, and nothing is saved until then. This replaces Card 1's "recorded: …" line.
- **Durations worked out from a date** (injury or surgery date) stay read-only, as today.
- **First episode.** A new optional `firstEpisode?: { n; unit; to? }` on the chief complaint and on secondary complaints.
  - Chief complaint: hidden when Episode = First; shown when Recurrent or Chronic; a quiet "+ first started" link when Episode is unanswered.
  - Secondary complaints have no Episode field, so they always show the quiet "+ first started" link.
  - **Placement (owner, 2026-12-04):** on the **Since** line, to the right of the current duration: "First started [n] [unit] ago". No separate row. It wraps to the next line on a phone.
  - The label is "First started … ago"; the quiet link is "+ first started". The visibility rules above are unchanged.
  - Card 1's narrow Since column shows it as one small line under the current duration ("1st: [n] [unit]").
- **Sentences.** The HPI and secondary sentences mention the first episode ("first episode 3 years ago") when it is present.
- **One component.** One shared duration input is used in Core and Card 1.

### B. FM Card 1 fixes

- **Rec/Con is editable** as a dropdown.
  - Primary: writes `painProfile.pattern` (Rec = Intermittent, Con = Constant).
  - Concurrent: a new optional `pattern?: 'Constant' | 'Intermittent'` on `SecondaryComplaintV14`.
- **Pain now / max** for the primary complaint: two score inputs writing `painProfile.nrs.current` and `nrs.worst`.
  - Concurrent complaints keep Severity.
  - Int rows keep their own VRS (now only).
- **Bug fix: two concurrent complaints on the same segment** (e.g. a left knee and a right knee) currently merge into one row, and typing a duration writes to both.
  - Card 1 rows must carry the secondary complaint's `id` from the seed.
  - Writes (`patchRowComplaint`, `setRowSide`, onset, duration) must target that complaint by `id`, not by segment.
  - The fix needs a regression test.
- **Phone layout.** It shows the same new fields stacked.

### C. MoVe: a new card before the grid

**Card numbering.** MoVe becomes FM **Card 3 "MoVe"**, placed between History and the grid. The cards are renumbered: 4 Grid, 5 Hypothesis & sequence, 6 Re-check. The jump bar follows.

**Suggestions.** Dashed chips; one tap adds a row; nothing is added automatically. Duplicates are removed by segment, side and movement name, ignoring case. The sources are:
- Card 1's painful movements, under each complaint's main segment and side.
- Core Objective:
  - ROM rows with `painful` or `full === false`.
  - `specialTests` with `result === 'Positive'`.
  - `neurodynamics` rows whose `value` reads positive (`/pos/i`).
  - Each is mapped to a segment through its `region` (the first complaint area of that region) and its side R/L → Right/Left.
- **Session notes:** the last earlier visit's MoVe rows, plus "+ Add all N from last visit".

**"+ Add test".** Segment (from Card 1 segments, falling back to all), side, and free text.

**Each row** shows Segment + Side, Movement / test, an optional **FM plane** tag, **Pre 0–10** and ✕.
- **Pre starts empty.** Pre-filling it from the VRS is removed.

**FM plane tag.** One of `An Re Me La Ir Er AL AM RL RM`, stored as the grid's plane codes.
- The diagonals are shown with the chart's names: AL = An-La, AM = An-Me, RL = Re-La, RM = Re-Me.
- **Suggestion.** For cardinal movements, a lookup table keyed by segment and movement gives a dashed "Suggest: Re" chip; one tap accepts it.
  - Functional tests (Squat, SLR …) get no suggestion but can be tagged.
  - The table lives in `src/domain/fm/fmMovePlanes.ts`. The owner reviewed and approved it on 2026-12-04. Matching is explicit by segment and movement (see the plan, Task 6). Spine rotation gets no suggestion.

**Data.** `fm.moVe[]` gains `plane?: FmPlane`.
- Older `pair` values convert on read (An-Me → AM, Re-La → RL, Re-Me → RM, An-La → AL), and `pair` is no longer written.
- The rows are just the stored list.
- Older notes whose Card 1 movements had typed Pre/Post are already stored, so they still show.
- Older Card 1 movements with nothing typed disappear from the list. They were never stored, so nothing is lost.

### D. PaVe grid cell

- The before grade is big and centred, and sets the cell's colour.
- The after-grade, when present, is small at the bottom right, as the bare grade with no arrow ("1", green).
- ✓ treated stays at the top right.
- This reverses today's display, where the after-grade takes the centre and the colour.
- The popover, the re-check and the grid all write the same `cell.post`, so they stay in step automatically. This is already true; keep it.

### E. Hypothesis & sequence (Card 5)

**Line 1**
- The hypothesis label, e.g. "Re sequence · R", with "Last visit: La sequence · R" in small type beneath.
- On the right: **Direction [Ascending] [Descending]**, labelled, with full words (the owner asked for the A / D placement to be fixed).
- The explanation line under the label is removed.

**Patterns row**
- The detected pattern and antagonist-pair chips, as today.
- The "Suggested … Use it" banner is removed.
- The "Densest" badge is not shown.

**Treat in order**
- Numbered steps "1 GE R Re" with a ✓ toggle.
- No grade and no before → after on steps.
- An ungraded step has a dashed amber outline, plus a title tooltip that links to the grid.
- `‹ › ✕` are visible but fainter (no hover-only, because of tablets).

**When the sequence is empty**
- "Use treated from Grid (N)" when 1+ grid points are ✓ (grid order).
- "Apply top findings" only when there are no candidates and a point is graded 2+.

**Adding points and reasoning**
- "+ Add point" lists graded grid points first as one-tap chips, with the segment / side / plane selects as a fallback.
- "+ Reasoning note" is a quiet toggle. It opens automatically when reasoning exists, and reveals the tags and text box.

**Undo on unticking ✓.** Unticking clears the after-grade, so it gets Undo. This applies in the grid and in the sequence. The re-check offers no untick.

### F. Re-check (Card 6)

The card runs in this order:
1. **Palpatory re-check**: treated points in sequence order, then any other treated points. Each shows `segment side plane  grade →` and the post-grade buttons, writing `cell.post`.
2. **MoVe re-test**: the Card 3 rows, with Pre (read-only here), a **Post 0–10** input and **Change** (negative = better, green).
3. **Response.** Better / Same / Worse, still `treatment.session.response`; the "same field as in Intervention" hint is removed.
   - Next to it: **overall pain after (optional)** `fm.postVrs` 0–10, shown as "`<today's pain now>` → [ ] /10".
   - The left number is shown only when Card 1's pain now is recorded on this note.
4. **"+ Add aftercare / next-visit note"**: a quiet toggle for `fm.notes`. It opens automatically when notes exist.

### G. Outcome at the next treatment (the chart's "treat 2°")

- On an FM tab of a **session note** with an earlier FM visit in the episode, a top block shows **"Last FM treatment · <date>"**.
  - It gives the hypothesis + direction, the treated points, and the MoVe changes, e.g. "knee flexion 6 → 2".
  - Next to it: **"Since that treatment"** Better / Same / Worse, stored as `fm.sinceLast` on **today's** note. The earlier note is never changed.
- "+ Add all N from last visit" lives in Card 3 (MoVe) only, not in this block.

### H. Print and summary

- The MoVe lines show the plane: "GE R Knee flexion (Re): 6 → 2".
- The print also includes "Overall pain 4 → 2" and "Since last treatment: Better".
- The FM print block appears when only notes or reasoning exist (today it is dropped).
- `fmPrintBlock` and `moVeLine` read `plane`, or `pair` converted.

## Data changes (all payload JSON, no migration)

| Where | Change |
|---|---|
| `ChiefComplaintV14.sinceExact`, `SecondaryComplaintV14.sinceExact` | + `to?: number` |
| `ChiefComplaintV14`, `SecondaryComplaintV14` | + `firstEpisode?: { n: number; unit: SinceUnit; to?: number }` |
| `SecondaryComplaintV14` | + `pattern?: 'Constant' \| 'Intermittent'` |
| `FmMoVe` | + `plane?: FmPlane`; `pair` read-only (converted) |
| `FmModuleV1` | + `postVrs?: number`, + `sinceLast?: 'Better' \| 'Same' \| 'Worse'` |

`cleanFm` and any complaint cleaner or upcaster must keep the new keys. The builder checks `upcast.ts` and `complaintSiteEdit.ts` (`promoteAreaToPrimary` copies `sinceExact`; it should copy `firstEpisode` too).

## Left to the builder

- The exact table contents in `fmMovePlanes.ts` (a draft, flagged for owner review).
- Mapping a region to a segment for Objective suggestions.
- Component split and file names. Test cases per section: the same-segment bug and old-note reading are required.

## Docs

`FEATURES_AND_SCHEMA.md` (the FM section, the Chief complaint since/first-episode fields, and the data table above) is updated in each commit that changes behaviour. No new India-only surface.
