// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { PathwayRecord } from '@/domain/sports/pathway';
import { AttachPathwaySheet } from './AttachPathwaySheet';

afterEach(cleanup);

const TODAY = '2026-12-10';
// 17 weeks before TODAY.
const SURGERY_17W = '2026-08-13';

function aclPayload(over: Partial<AssessmentPayloadV14['chiefComplaint']> = {}): AssessmentPayloadV14 {
  const p = emptyPayloadV14();
  return {
    ...p,
    chiefComplaint: {
      ...p.chiefComplaint,
      anatomicalRegion: 'Knee',
      side: 'Right',
      postSurgical: { procedure: 'ACL reconstruction hamstring graft with meniscus repair', surgeryDate: SURGERY_17W },
      ...over,
    },
  };
}

function setup(payload = aclPayload(), patient: { age?: number | null; dateOfBirth?: string | null } = { age: 24 }) {
  const onConfirm = vi.fn<(r: PathwayRecord) => void>();
  const onClose = vi.fn();
  render(<AttachPathwaySheet open payload={payload} patient={patient} today={TODAY} onClose={onClose} onConfirm={onConfirm} />);
  return { onConfirm, onClose };
}

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('AttachPathwaySheet', () => {
  it('shows defaults for a post-op ACLR 17 weeks ago, prefilled from the note', () => {
    setup();
    expect(pressed('Primary ACLR')).toBe('true');
    expect(pressed('Post-op')).toBe('true');
    expect(pressed('Right')).toBe('true');
    expect(pressed('Hamstring')).toBe('true');
    expect(pressed('Meniscus repair')).toBe('true');
    expect(screen.getByText('17 weeks ago')).toBeTruthy();
    expect(within(screen.getByTestId('preview-phase-3')).getByText(/starts here/)).toBeTruthy();
    expect(screen.getByTestId('preview-phase-4').textContent).toContain('later');
    expect(screen.getByRole('button', { name: 'Confirm: start at phase 3' })).toBeTruthy();
    expect(screen.getByTestId('pathway-soft-note').textContent).toContain('9 months');
  });

  it('hides status and surgery fields for non-operative', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Non-operative' }));
    expect(screen.queryByRole('button', { name: 'Post-op' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Surgery date' })).toBeNull();
    expect(screen.queryByTestId('pathway-soft-note')).toBeNull();
    expect(screen.queryByTestId('preview-phase-0')).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm: start at phase 1' })).toBeTruthy();
  });

  it('accepts a month-only surgery date', () => {
    const { onConfirm } = setup(aclPayload({ postSurgical: { procedure: 'ACL' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Right' }));
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '08' } });
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2026' } });
    expect(screen.getByText(/about 16 weeks ago/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Confirm: start at phase/ }));
    expect(onConfirm.mock.calls[0][0].surgeryDate).toBe('2026-08');
  });

  it('shows the under-20 callout from date of birth, and none at 24', () => {
    setup(aclPayload(), { dateOfBirth: '2007-03-01' });
    expect(screen.getByTestId('pathway-under20').textContent).toContain('Under 20: re-injury risk is higher');
    cleanup();
    setup(aclPayload(), { dateOfBirth: '2002-03-01' });
    expect(screen.queryByTestId('pathway-under20')).toBeNull();
  });

  it('Confirm writes the pathway record', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: start at phase 3' }));
    const rec = onConfirm.mock.calls[0][0];
    expect(rec).toMatchObject({
      kind: 'aclr',
      status: 'active',
      side: 'R',
      surgeryDate: SURGERY_17W,
      graft: 'hamstring',
      procedures: ['meniscus_repair'],
      phase: 3,
      templateVersion: 'aclTemplate@1',
    });
    expect(Number.isNaN(Date.parse(rec.attachedAt))).toBe(false);
  });

  it('Not now writes nothing', () => {
    const { onConfirm, onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('the phase picker changes the written phase', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Phase 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: start at phase 2' }));
    expect(onConfirm.mock.calls[0][0].phase).toBe(2);
  });
});
