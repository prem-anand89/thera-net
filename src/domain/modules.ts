import { CARE_LOCATION_LABELS, clinicCareLocations } from './careLocations';
import { featureOpenToClinic, type EarlyFeature } from './earlyAccess';
import type { PlanFeature } from './plans';
import { sportsOnForClinic } from './sports/aclSwitch';
import type { Clinic } from './types';

/**
 * The whole features a clinic can turn on, in one list: Settings › Modules draws its rows from it and Settings search
 * finds them from it. A new module is added here, not on the page.
 */
export type ModuleKey = 'fascial' | 'exercises' | 'sports' | 'inpatient' | 'booking' | 'hr' | 'partner';
/** `soon`: still being tested and not open to this clinic. `plan`: a bigger plan has it. */
export type ModuleState = 'on' | 'off' | 'soon' | 'plan';
/** The modules with a plain switch on the page. The others are turned on in their own card, or are always on. */
export type SwitchModuleKey = 'sports' | 'inpatient' | 'hr';

interface ModuleBase {
  key: ModuleKey;
  name: string;
  description: string;
  /** Shown just after it is turned off. */
  offNote?: string;
  group: 'clinical' | 'running';
  /** The plan feature it needs. null: every plan. */
  feature: PlanFeature | null;
  /** Set while it is being tested with a few clinics. */
  early: EarlyFeature | null;
  /** Where its settings are: a Settings tab, or the Team page, and the card to scroll to. */
  settings?: { tab: 'general' | 'booking' | 'billing' | 'team'; card: string };
  /** Words for Settings search. A `form` module is found by its own card instead, so it needs none. */
  keywords?: string[];
}
/** `switch` turns on here; `form` opens its own card, which has more to fill in or confirm; `status` only says if it is on. */
export type ClinicModule = ModuleBase & ({ control: 'switch'; key: SwitchModuleKey } | { control: 'form' | 'status' });

export const CLINIC_MODULES: readonly ClinicModule[] = [
  {
    key: 'fascial',
    name: 'Fascial Manipulation',
    description: 'Segments, palpation grid and sequences in notes.',
    group: 'clinical',
    feature: 'fascial',
    early: null,
    control: 'status',
    keywords: ['fascial manipulation', 'fm', 'stecco', 'fascia'],
  },
  {
    key: 'sports',
    name: 'Sports',
    description: 'ACL pathway and sport tests in notes.',
    offNote: 'Patients already on a pathway keep it.',
    group: 'clinical',
    feature: 'sports',
    early: 'sports',
    control: 'switch',
    keywords: ['sports', 'acl', 'pathway', 'athlete', 'return to sport'],
  },
  {
    key: 'exercises',
    name: 'Exercises',
    description: 'Exercise library and home programs for patients.',
    group: 'clinical',
    feature: null,
    early: 'exercises',
    control: 'status',
    keywords: ['exercises', 'home program', 'hep', 'library'],
  },
  {
    key: 'inpatient',
    name: CARE_LOCATION_LABELS.ward,
    description: 'Admit patients, ward rounds, discharge bill.',
    offNote: 'Saved admissions are kept.',
    group: 'clinical',
    feature: 'inpatient',
    early: 'inpatient',
    control: 'switch',
    settings: { tab: 'general', card: 'settings-card-inpatient' },
    keywords: ['inpatient', 'admission', 'admit', 'ward rounds', 'discharge'],
  },
  {
    key: 'booking',
    name: 'Online booking',
    description: 'Patients request appointments from your booking link.',
    group: 'running',
    feature: 'booking',
    early: null,
    control: 'form',
    settings: { tab: 'booking', card: 'settings-card-booking-online' },
  },
  {
    key: 'hr',
    name: 'HR & Expenses',
    description: 'Leave, attendance, clinic expenses and monthly profit.',
    offNote: 'Leave, attendance and expenses are hidden. Saved records are kept.',
    group: 'running',
    feature: 'hr',
    early: null,
    control: 'switch',
    settings: { tab: 'team', card: 'team-card-attendance-rules' },
    keywords: ['hr', 'leave', 'expenses', 'profit', 'attendance', 'manager'],
  },
  {
    key: 'partner',
    name: 'Partner revenue share',
    description: 'Share visit revenue with a hospital or centre.',
    group: 'running',
    feature: 'revenueSplit',
    early: null,
    control: 'form',
    settings: { tab: 'billing', card: 'settings-card-billing-partner' },
  },
];

type Can = (feature: PlanFeature) => boolean;

export function planAllows(m: ClinicModule, can: Can): boolean {
  return m.feature === null || can(m.feature);
}

function isOn(key: ModuleKey, clinic: Clinic, can: Can): boolean {
  switch (key) {
    case 'fascial':
      return can('fascial');
    case 'sports':
      return sportsOnForClinic(clinic);
    case 'exercises':
      return featureOpenToClinic('exercises', clinic);
    case 'inpatient':
      return clinicCareLocations(clinic).includes('ward');
    case 'booking':
      // The server closes the booking page on a plan without it, whatever the switch says.
      return Boolean(clinic.onlineBookingEnabled) && can('booking');
    case 'hr':
      return Boolean(clinic.hrEnabled);
    case 'partner':
      return Boolean(clinic.hasPartner);
  }
}

/** What the row says. A module left on after moving to a smaller plan still reads `on`, so it can be turned off. */
export function moduleState(m: ClinicModule, clinic: Clinic, can: Can): ModuleState {
  if (isOn(m.key, clinic, can)) return 'on';
  if (m.early && !featureOpenToClinic(m.early, clinic)) return 'soon';
  return planAllows(m, can) ? 'off' : 'plan';
}

/** At least one place to see patients must stay on. */
export function canTurnOff(m: ClinicModule, clinic: Clinic): { ok: boolean; reason?: string } {
  if (m.key === 'inpatient' && clinicCareLocations(clinic).every((l) => l === 'ward')) {
    return { ok: false, reason: `Turn on ${CARE_LOCATION_LABELS.clinic} or ${CARE_LOCATION_LABELS.home} first.` };
  }
  return { ok: true };
}

/** The clinic fields a switch changes. Pass the latest saved clinic, so other places and settings are kept. */
export function moduleSwitchPatch(key: SwitchModuleKey, clinic: Clinic, next: boolean): Partial<Clinic> {
  if (key === 'sports') return { sportsEnabled: next };
  if (key === 'hr') return { hrEnabled: next };
  const others = clinicCareLocations(clinic).filter((l) => l !== 'ward');
  return { careLocations: next ? [...others, 'ward'] : others };
}
