# FM + HEP on a website — direction note (parked, not a plan)

Status: **direction only. Nothing is built, no migration written, and nothing here is decided until the website project starts.** The earlier long draft (tier, limits, sign-up RPC, shell, payments, expiry) is in git history (`04ec6197`) if it is ever wanted.

## The idea worth keeping
The app already scopes everything by clinic, with plan tiers in `clinic_plans`. So a website account can be **a one-person clinic on its own plan tier, and an FM case is a `patients` row (initials or first name, age) plus one assessment note holding `modules.fm`.** Upgrading to the full app is then a plan change on the same clinic: nothing is copied or moved. Same Supabase project, same codebase, FM never duplicated.

## What to protect while building FM today
These keep that idea possible at no extra cost:
1. **FM keeps complaint and history facts only in the Core shape** (Chief complaint, History rows). FM-only fields hold only what Core has no home for (VRS, painful movements, grid, sequence, Mo/Ve, notes, direction).
2. **A case must stay a patient + one note.** Do not add FM data that lives outside the assessment payload or the session note.
3. **Keep `src/domain/fm/` free of app-shell imports** (no routing, clinic settings, billing), so it can run in a reduced shell.
4. **FM Cards 1–2 stay able to create and edit the complaint and history on their own** (they already add / remove areas, change sides, add events). A future "New case" form only has to start the first complaint.
5. **No patient identity assumed beyond name and age** in FM screens and print.

## Left for when the website starts
Plan tier and its migration, the case limit (idea: 10 cases, visits unlimited), sign-up function and email checks, reduced shell and "New case" form, Cloudflare Pages / Turnstile / CORS, payments Worker, trial expiry, HEP trial limits (Lite caps already exist), pricing, legal review for other countries.

## Earlier owner leanings (revisit then)
Sign-in required, same credentials as theranet; web users reach FM and HEP only; initials or first name plus age; "+ FM" opt-in setting later.
