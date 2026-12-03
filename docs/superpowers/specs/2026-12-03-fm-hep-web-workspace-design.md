# FM + HEP on the website — design note (DRAFT for owner approval)

Status: **not built, no migration written.** Decisions below are the owner's (2026-12-03); everything under "Proposal" is for approval.

## Decisions already made
- Same Supabase project and same codebase as the app; the FM module is not duplicated.
- Website visitors sign in (same credentials as theranet). On the website they reach **FM and HEP only**; full access or a trial of the whole app means signing in to theranet with the same credentials.
- Standalone FM cases hold only initials or first name, plus age.
- FM trial: **10 cases**, visits unlimited per case, deleting a case frees a slot. The number lives in the database, not in code.
- Website hosted on Cloudflare (Vercel's free plan does not allow commercial use — verify current terms). Exercise media stays in R2.
- Not now: the "+ FM" opt-in setting, investigations / medications / posture fields, a planned-movement list.

## Key idea: a web account is a tiny clinic, a case is a patient
The app already scopes everything by clinic (`clinic_id`, `is_hep_staff`, `can_use_module`, `clinic_plans`). So instead of a second data model:

- **Sign-up on the website creates a one-person clinic ("web workspace")** with a new plan tier `web` in `clinic_plans`.
- **An FM case = a `patients` row** (name = initials or first name, age; `mrno` auto-generated) **+ one assessment note** holding `modules.fm`. FM's Cards 1–2 already read and write the Core shape (complaint areas, side, history rows through the area-picker rules), so the case data is already in Core format.
- **Upgrade = change that same clinic's plan tier** (trial / paid). Nothing is copied or moved; the cases become ordinary patients the clinic can complete (phone, full assessment) in the full app. The "attach to a patient" step then only matters for someone who already has the patient in a different clinic — defer it.

This is why the "connection point" is not a new link field: standalone and linked are the same data, differing only in which screens the plan unlocks.

## Proposal
1. **Plan tier `web`** (new value in the `clinic_plans.plan_tier` check; `plan_tier_defaults`, `TIER_LIMITS`, `tierIncludes()` and the parity test updated together). Includes FM and HEP only; every other module is off via `can_use_module`.
2. **Limits in the database, not only the screens:** `web_case_limit` (10) checked where a patient is created in a `web` clinic; HEP reuses the Lite caps that already exist (`hep_tier_limits`: 10 exercises, 5 active programs). Library access = the TheraNet Library (`starter_exercises`) plus own exercises.
3. **Website shell:** same Vite build, deployed to Cloudflare Pages on a subdomain; a `web` clinic sees a reduced shell (cases list, FM, HEP, account) and any other route shows "Start your trial in theranet". Marketing pages are a separate static site on the main domain.
4. **FM standalone case start:** a small "New case" form (initials / first name, age, region, side, onset, duration, VRS) that fills the Core Chief complaint; after that Cards 1–2 are fully editable (they already add / remove areas, change sides, add history events). No full Core editor on the web.
5. **Sign-up RPC** `create_web_workspace` (security definer, authenticated): makes the clinic, the membership, the `clinic_plans` row. Email verification required; Cloudflare Turnstile on sign-up; per-account rate limits.
6. **Payments:** a Cloudflare Worker (or a Supabase Edge Function) receives the Razorpay / Stripe webhook and only updates `clinic_plans` through the service role. No card data touches our code.
7. **Housekeeping:** trial workspaces inactive for a set period are archived, then deleted after a notice; export (print / PDF) stays available.

## Migrations this implies (none applied)
- `clinic_plans.plan_tier` check + `plan_tier_defaults()` gain `web`; a `web_case_limit` column or function.
- `create_web_workspace` RPC; a case-limit guard on patient insert for `web` clinics.
- Possibly a `clinics.workspace_kind` marker if the shell needs to know it is a web workspace without reading the plan.
Per CLAUDE.md each ships with a file in `supabase/migrations/` and a matching history row.

## Risks and open points
- **Strangers' data beside real patient data.** Row-level security is clinic-scoped and must be reviewed for the new tier before launch. Initials-only is a policy, not a technical guarantee: the notes field can still hold free text, so the sign-up terms must say "no full names or contact details".
- **Abuse and cost** (free sign-ups, storage, media): limits, Turnstile, expiry above.
- **Offline-first sync** (Dexie + outbox) will run for web users too; confirm it behaves for a one-clinic account and that the service-worker cache rules suit the Cloudflare host (auth redirect URLs, CORS, and the `hep-media` function need the new origin).
- **Privacy law abroad** (GDPR and similar): initials + age reduces exposure but legal review is the owner's call before marketing outside India.
- **Not decided:** price and tier name for the paid web plan; whether HEP trial limits stay Lite's 10 / 5; Excel import of the old FM sheet (later).

## Suggested order
1. Plan tier + case limit + `create_web_workspace` (migration, owner-approved).
2. "New case" form and reduced shell, behind the tier.
3. Cloudflare Pages deploy, sign-up page, Turnstile.
4. Payments Worker.
5. HEP trial pass (limits already exist; check library subset and media access).
