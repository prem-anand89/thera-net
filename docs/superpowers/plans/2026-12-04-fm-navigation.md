# FM navigation and layout (2026-12-04)

Builder: Gemini. Mockup (follow it): `docs/superpowers/specs/2026-12-04-fm-navigation-mockup.html` (image: `.png`).
Owner approved the mockup, "Remove FM" inside a ⋯ menu, and the narrow desktop MoVe table. No database change.

Rules: one commit per task, each with tests; explicit `type` on buttons; stage only the files you changed (never
`git add -A`); update `FEATURES_AND_SCHEMA.md` in the same commit, re-reading it from disk first (do not rewrite the
file). Run `npm run typecheck && npm run lint && npm run test && npm run build` before the last commit.

## N1. One pinned row in the assessment editor
- While `editorView === 'fm'`, the section strip (`sectionStripEl` in `AssessmentEditorPage.tsx`) shows
  **Core | FM**, a divider, then the six FM card pills. The Core section pills, "n/7 recorded" and Expand / Collapse
  all are not shown in FM.
- While in Core, **Core | FM** sits at the start of the same strip when the note has FM; then the Core pills as today.
  A note without FM keeps today's **+ FM** button and hint where they are.
- Remove the separate `FmTabs` row once its switch lives in the strip, and the `FmWorkspace` jump bar **in the
  assessment editor only**. The session-note pop-up (`SessionFmPanel`) keeps its own jump bar: it has no strip.
- FM pills: highlight the card on screen (scroll spy), filled dot when the card has data (a pure function in
  `src/domain/fm/`, with tests), and on phone scroll the strip so the active pill is visible, with the same edge fades
  as the Core strip.
- Anything that jumps to a Core section while FM is open (right rail, body chart, banners, `jumpTo`) must first switch
  to Core, then scroll. Today it scrolls a hidden section.
- Update `--fm-anchor-mt` so a tapped card's heading lands just under the pinned bars (phone, iPad, desktop, short
  landscape).

## N2. Remove FM moves into the ⋯ menu
- Phone and iPad: an item "Remove FM" in the existing ⋯ menu. Desktop: add a ⋯ button beside Print holding it.
- Shown only when the note has FM and is not read-only. Keep today's behaviour exactly: confirm when FM holds data
  (with the graded-point count), then Undo.

## N3. No outer box
- `FmWorkspace` in the assessment editor has no border or side padding around the cards on phone and iPad. Desktop may
  keep its white background. Check that the iPad Mini (744px) Ante · Retro grid with **Both** shows all 20 columns
  without sideways scrolling; say what you measured.
- Hide card subtitles on phones.

## N4. Phone layout for Card 3 and Card 6 (below the `tab:` breakpoint)
- Card 3: one stacked block per test: segment, side, plane (with its Suggest chip) and ✕ on top; name and
  "Pain before" score below. Editing, blocking duplicates, Undo and the aria labels stay as they are.
- Card 6 MoVe re-test: segment, side, plane and the change on top; name, "6 →" and the Post score below.
- Render one layout at a time (not both hidden by CSS), so labels are not duplicated.
- No sideways scrolling at 360px.

## N5. Desktop MoVe tables
- Card 3 and Card 6 tables: fixed column widths, about 720px wide at most, so the score sits near the name. The
  Working hypothesis line takes the same width.

## N6. Small items
- Concurrent complaint's pain column reads **Severity**, not "VRS (n-M)" (it holds Mild / Moderate / Severe).
- Widen Rec/Con so "Not set" is not cut off.
- Card 4 "From History" chips and Card 5 pattern chips wrap as one block of text on phones, not three columns.
- "was 5/10 before treatment today" must not start a wrapped line with "·".
- Side switch "R · 5": show the count as a small badge.

## Review
Claude reviews each task's diff; one Opus review of N1 and N2 before pushing. When done, delete this file's section in
the plan index.
