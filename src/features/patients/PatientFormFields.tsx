import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { PhoneField } from '@/components/PhoneField';
import { Field, inputCls } from '@/components/ui';
import { homeCareOn } from '@/domain/careLocations';
import { isPatientReferralSource, referralDetailSuggestions } from '@/domain/patientReferral';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import type { Clinic, ReferringSourceItem } from '@/domain/types';
import { ReferringPatientPicker } from './ReferringPatientPicker';
import {
  ageFromDateOfBirth,
  localDateStr,
  POSITION_MAX_LENGTH,
  SPORT_LEVEL_LABELS,
  SPORT_LEVELS,
  SPORT_MAX_LENGTH,
  SPORT_SUGGESTIONS,
  type SportLevel,
} from '@/domain/athleteProfile';

export interface PatientFormValue {
  name: string;
  phone: string;
  age: string;
  sex: string;
  primaryCondition: string;
  referringSourceId: string;
  referringSourceDetail: string;
  /** The registered referring patient's id, '' for none (a source flagged as patient-referral). */
  referredByPatientId: string;
  email: string;
  altPhone: string;
  address: string;
  mrno: string;
  /** YYYY-MM-DD or ''. When set, Age is worked out from it. */
  dateOfBirth: string;
  /** Athlete profile (More details → Plays sport). `sportLevel === ''` means Plays sport is off. */
  sport: string;
  sportLevel: SportLevel | '';
  sportPosition: string;
}

const SEX_OPTIONS = ['M', 'F', 'Other'] as const;

/**
 * Shared patient fields used by both AddPatientSheet and EditPatientModal.
 * Order: Name *, Phone (+ optional afterPhone slot), Age + Sex (chips), Current condition,
 * Referral source (+ detail), then More details (optional): Email, Alternate phone, Address (home care), Patient ID,
 * Plays sport (sport, level, position). An optional Date of birth opens under Age.
 */
export function PatientFormFields({
  value,
  onChange,
  disabled = false,
  clinic,
  referringSources,
  mode,
  editingPatientId,
  afterPhone,
  onEnterSubmit,
}: {
  value: PatientFormValue;
  onChange: (next: PatientFormValue) => void;
  disabled?: boolean;
  clinic: Clinic;
  referringSources: readonly ReferringSourceItem[];
  mode: 'add' | 'edit';
  /** The patient being edited, so they are never offered as their own referrer. */
  editingPatientId?: string | null;
  /** Slot directly under Phone for look-alike notices / phone hints. */
  afterPhone?: ReactNode;
  /** Optional Enter-to-submit handler for single-line text inputs. */
  onEnterSubmit?: () => void;
}) {
  const uid = useId();
  const id = (field: string) => `${uid}-${field}`;

  const patch = (partial: Partial<PatientFormValue>) => onChange({ ...value, ...partial });

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && onEnterSubmit && !disabled) {
      e.preventDefault();
      onEnterSubmit();
    }
  };

  const selectedSource = referringSources.find((s) => s.id === value.referringSourceId);
  // Names already typed for this source in the clinic (doctors, hospitals, channels), for the detail field's datalist.
  const clinicPatients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  const detailSuggestions = referralDetailSuggestions(clinicPatients ?? [], value.referringSourceId);
  const showHomeAddress = homeCareOn(clinic);
  const playsSport = value.sportLevel !== '';
  const moreDetailsDefaultOpen = Boolean(
    value.email ||
      value.altPhone ||
      (showHomeAddress && value.address) ||
      (mode === 'add' && value.mrno) ||
      playsSport
  );
  const today = localDateStr();
  const [dobOpen, setDobOpen] = useState(Boolean(value.dateOfBirth));
  const showDob = dobOpen || Boolean(value.dateOfBirth);
  const dobAge = ageFromDateOfBirth(value.dateOfBirth, today);

  return (
    <div className="grid grid-cols-1 gap-3">
      <Field label="Name *" htmlFor={id('name')}>
        <input
          id={id('name')}
          type="text"
          className={inputCls}
          value={value.name}
          onChange={(e) => patch({ name: e.target.value })}
          onKeyDown={handleKeyDown}
          placeholder="Patient name"
          disabled={disabled}
          autoFocus={mode === 'add'}
        />
      </Field>

      <Field label="Phone" htmlFor={id('phone')}>
        <PhoneField
          id={id('phone')}
          placeholder={mode === 'add' ? 'Recommended' : undefined}
          value={value.phone}
          onChange={(phone) => patch({ phone })}
          disabled={disabled}
        />
      </Field>

      {afterPhone}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={dobAge != null ? 'Age (from date of birth)' : 'Age'} htmlFor={id('age')}>
          <input
            id={id('age')}
            type="number"
            min={0}
            max={150}
            className={inputCls}
            placeholder="Optional"
            value={dobAge != null ? String(dobAge) : value.age}
            onChange={(e) => patch({ age: e.target.value })}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            readOnly={dobAge != null}
          />
        </Field>

        <div>
          <span id={id('sex-label')} className="mb-1 block text-label font-medium text-[var(--muted)]">
            Sex
          </span>
          <div role="group" aria-labelledby={id('sex-label')} className="flex gap-1.5">
            {SEX_OPTIONS.map((opt) => {
              const selected = value.sex === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => patch({ sex: selected ? '' : opt })}
                  className={`flex-1 min-h-10 rounded-lg border px-3 text-sm font-medium transition-colors disabled:opacity-50 ${
                    selected
                      ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]/50 hover:bg-[var(--paper)]'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {showDob ? (
        <Field label="Date of birth (optional)" htmlFor={id('dob')}>
          <input
            id={id('dob')}
            type="date"
            className={inputCls}
            max={today}
            value={value.dateOfBirth}
            onChange={(e) => patch({ dateOfBirth: e.target.value })}
            disabled={disabled}
          />
        </Field>
      ) : (
        <button
          type="button"
          className="-mt-1 self-start min-h-9 rounded-md px-1 text-sm font-medium text-[var(--teal-strong)] hover:underline disabled:opacity-50"
          onClick={() => setDobOpen(true)}
          disabled={disabled}
        >
          + Date of birth
        </button>
      )}

      <Field label="Current condition" htmlFor={id('condition')}>
        <input
          id={id('condition')}
          type="text"
          className={inputCls}
          placeholder="e.g. Neck Pain"
          value={value.primaryCondition}
          onChange={(e) => patch({ primaryCondition: e.target.value })}
          onKeyDown={handleKeyDown}
          disabled={disabled}
        />
      </Field>

      <Field label="Referral source" htmlFor={id('referral')}>
        <select
          id={id('referral')}
          className={inputCls}
          value={value.referringSourceId}
          onChange={(e) =>
            patch({
              referringSourceId: e.target.value,
              referringSourceDetail: '',
              // Switching the source (e.g. Word of mouth to Online) must not leave a dangling patient link.
              referredByPatientId: '',
            })
          }
          disabled={disabled}
        >
          <option value="">—</option>
          {referringSources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>

      {isPatientReferralSource(selectedSource) && (
        <Field label="Referring patient" htmlFor={id('referrer')}>
          <ReferringPatientPicker
            inputId={id('referrer')}
            clinicId={clinic.id}
            selectedId={value.referredByPatientId}
            excludeId={editingPatientId}
            onChange={(referredByPatientId) =>
              // A registered patient is stored by id only; the typed name is the fallback, so clear it when one is picked.
              patch(
                referredByPatientId
                  ? { referredByPatientId, referringSourceDetail: '' }
                  : { referredByPatientId }
              )
            }
            disabled={disabled}
          />
        </Field>
      )}

      {selectedSource?.detailLabel && !value.referredByPatientId && (
        <Field
          label={
            isPatientReferralSource(selectedSource)
              ? 'Or type the name if not registered'
              : selectedSource.detailLabel
          }
          htmlFor={id('referral-detail')}
        >
          <input
            id={id('referral-detail')}
            type="text"
            className={inputCls}
            value={value.referringSourceDetail}
            onChange={(e) => patch({ referringSourceDetail: e.target.value })}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            list={detailSuggestions.length ? id('referral-suggest') : undefined}
            autoComplete="off"
          />
          {detailSuggestions.length > 0 && (
            <datalist id={id('referral-suggest')} data-testid="referral-detail-suggestions">
              {detailSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          )}
        </Field>
      )}

      <details
        className="rounded-lg border border-[var(--border)] px-3 py-2"
        open={moreDetailsDefaultOpen}
      >
        <summary className="cursor-pointer text-sm font-medium text-[var(--ink)]">
          More details <span className="font-normal text-[var(--muted)]">(optional)</span>
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-3">
          <Field label="Email" htmlFor={id('email')}>
            <input
              id={id('email')}
              type="email"
              className={inputCls}
              value={value.email}
              onChange={(e) => patch({ email: e.target.value })}
              onKeyDown={handleKeyDown}
              disabled={disabled}
            />
          </Field>

          <Field label="Alternate phone" htmlFor={id('alt-phone')}>
            <PhoneField
              id={id('alt-phone')}
              placeholder="Family member, landline…"
              value={value.altPhone}
              onChange={(altPhone) => patch({ altPhone })}
              disabled={disabled}
            />
          </Field>

          {showHomeAddress && (
            <Field label="Address (optional)" htmlFor={id('address')}>
              <textarea
                id={id('address')}
                rows={2}
                className={inputCls}
                placeholder="For home visits"
                value={value.address}
                onChange={(e) => patch({ address: e.target.value })}
                disabled={disabled}
              />
            </Field>
          )}

          <div>
            <Field label="Patient ID" htmlFor={id('mrno')}>
              <input
                id={id('mrno')}
                type="text"
                className={inputCls}
                placeholder={mode === 'add' ? 'Leave blank to auto-generate' : undefined}
                value={value.mrno}
                onChange={(e) => patch({ mrno: e.target.value })}
                onKeyDown={handleKeyDown}
                disabled={disabled}
              />
            </Field>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Set automatically. Change only to override.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <button
              type="button"
              aria-pressed={playsSport}
              disabled={disabled}
              onClick={() =>
                patch(playsSport ? { sport: '', sportLevel: '', sportPosition: '' } : { sportLevel: 'recreational' })
              }
              className={`self-start min-h-10 rounded-lg border px-3 text-sm font-medium transition-colors disabled:opacity-50 ${
                playsSport
                  ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]/50'
              }`}
            >
              Plays sport
            </button>
            {playsSport && (
              <>
                <Field label="Sport" htmlFor={id('sport')}>
                  <input
                    id={id('sport')}
                    type="text"
                    className={inputCls}
                    placeholder="e.g. Football"
                    maxLength={SPORT_MAX_LENGTH}
                    value={value.sport}
                    onChange={(e) => patch({ sport: e.target.value })}
                    onKeyDown={handleKeyDown}
                    disabled={disabled}
                    list={id('sport-suggest')}
                    autoComplete="off"
                  />
                  <datalist id={id('sport-suggest')}>
                    {SPORT_SUGGESTIONS.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                  {!value.sport.trim() && (
                    <p className="mt-1 text-xs text-[var(--muted)]">Enter the sport to save the athlete details.</p>
                  )}
                </Field>
                <div>
                  <span id={id('level-label')} className="mb-1 block text-label font-medium text-[var(--muted)]">
                    Level
                  </span>
                  <div role="group" aria-labelledby={id('level-label')} className="flex flex-wrap gap-1.5">
                    {SPORT_LEVELS.map((lvl) => {
                      const selected = value.sportLevel === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          aria-pressed={selected}
                          disabled={disabled}
                          onClick={() => patch({ sportLevel: lvl })}
                          className={`min-h-10 rounded-lg border px-3 text-sm font-medium transition-colors disabled:opacity-50 ${
                            selected
                              ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]/50'
                          }`}
                        >
                          {SPORT_LEVEL_LABELS[lvl]}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Field label="Position (optional)" htmlFor={id('position')}>
                  <input
                    id={id('position')}
                    type="text"
                    className={inputCls}
                    placeholder="e.g. Winger, fast bowler"
                    maxLength={POSITION_MAX_LENGTH}
                    value={value.sportPosition}
                    onChange={(e) => patch({ sportPosition: e.target.value })}
                    onKeyDown={handleKeyDown}
                    disabled={disabled}
                  />
                </Field>
              </>
            )}
          </div>
        </div>
      </details>
    </div>
  );
}
