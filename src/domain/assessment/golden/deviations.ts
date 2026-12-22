/**
 * Deliberate differences from the prototype's saved output (owner, 2026-11-24, "accept all"):
 * - Safety keeps "GP" in capitals; the printed note gives the disposition rationale and advice when a flag is Yes.
 * - The printed Impression includes the reasoning / differential.
 * - The printed Intervention lists every recorded load-management field.
 * - The printed Plan includes criteria and education (the next-visit memo and HEP stay off print).
 * - The printed Objective carries the examination notes text (owner, 2026-11-25), not "examination notes added".
 * Key: `${case}|${sectionId}|${mode}`. Every other case, section and mode must equal the prototype exactly.
 */
export const PORT_DEVIATIONS: Readonly<Record<string, string>> = {
  "N|sec-objective|print":
    "Key findings: flexion R 110° painful, L WNL; extension R -15°, L 0° (15° difference); quadriceps R 4-/5; hamstrings LSI 74%; and 3 more. Observed: moderate effusion, mild atrophy, bruising, localised tenderness — joint line, trigger points and warmth. Recorded: 2 movements, 3 muscle groups, 2 special tests and 3 other items. Neuro screen recorded. Screened — no other deficits. Examination notes: Patient guarded on right knee flexion.",
  "L|sec-safety-checkpoint|fold":
    "Red flag identified: constant, worsening pain not eased by rest or position (incl. night pain) — GP / specialist contact. On a blood thinner (Aspirin 75 mg). Has an implant or pacemaker (Dental implant).",
  "L|sec-safety-checkpoint|print":
    "Red flag identified: constant, worsening pain not eased by rest or position (incl. night pain) — GP / specialist contact. Rationale: Night pain waking patient; GP notified and gentle ROM proceeded. Advice given: Seek urgent review if fever or swelling develops. On a blood thinner (Aspirin 75 mg). Has an implant or pacemaker (Dental implant).",
  "L|sec-clinical-impression|print":
    "Working diagnosis: Medial compartment knee osteoarthritis. Irritability moderate. Prognosis favorable. Precautions: Avoid deep loaded flexion. Reasoning: Joint-line tenderness and morning stiffness favour OA; night pain warrants GP review.",
  "L|sec-intervention|fold":
    "Risks noted: allergy: Adhesive / Tape, Penicillin — check before taping, on blood thinner: Aspirin 75 mg and implants / pacemaker: Dental implant. Treatment: joint mobilisation (grade III, 5 mins), strengthening (general) (quad sets). Response to treatment: better. Weight-bearing: WBAT. ROM limit: 0–110° pain-free.",
  "L|sec-intervention|print":
    "Risks noted: allergy: Adhesive / Tape, Penicillin — check before taping, on blood thinner: Aspirin 75 mg and implants / pacemaker: Dental implant. Treatment: joint mobilisation (grade III, 5 mins), strengthening (general) (quad sets). Response to treatment: better. Weight-bearing: WBAT. ROM limit: 0–110° pain-free.",
  "L|sec-plan-goals|print":
    "Goal: Walk 30 minutes without pain (baseline NPRS 5/10; target NPRS 2/10; by 15 Jan 2027). Phase: subacute. Visits 2×/wk for 6 wks. Review on 10 Dec 2026. Criteria and next steps: Progress to stairs when walking 30 min with pain <=2/10. Education: Load progression, HEP.",
};
