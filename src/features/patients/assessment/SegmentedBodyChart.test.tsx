// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import { SegmentedBodyChart } from './SegmentedBodyChart';

afterEach(cleanup);

describe('SegmentedBodyChart (P3 slice 3 part 2)', () => {
  it('opens Enlarge overlay, closes via Close button and Escape, and returns focus to Enlarge button', () => {
    const payload = emptyPayloadV14();
    render(<SegmentedBodyChart payload={payload} readOnly={false} />);

    const enlargeBtn = screen.getByRole('button', { name: '⤢ Enlarge' });
    expect(screen.queryByRole('dialog', { name: 'Enlarged body chart' })).toBeNull();

    // Open overlay
    fireEvent.click(enlargeBtn);
    const dialog = screen.getByRole('dialog', { name: 'Enlarged body chart' });
    expect(dialog).toBeTruthy();

    // Close via Close button -> focus returns to Enlarge button
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Enlarged body chart' })).toBeNull();
    expect(document.activeElement).toBe(enlargeBtn);

    // Reopen and close via Escape -> focus returns to Enlarge button
    fireEvent.click(enlargeBtn);
    expect(screen.getByRole('dialog', { name: 'Enlarged body chart' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Enlarged body chart' })).toBeNull();
    expect(document.activeElement).toBe(enlargeBtn);
  });

  it('shows segment name when tapping a small segment expanded hit area and allows setting region', () => {
    const payload = emptyPayloadV14();
    const onSelectRegion = vi.fn();
    const { container } = render(
      <SegmentedBodyChart payload={payload} readOnly={false} onSelectRegion={onSelectRegion} />,
    );

    // Small segments (hands, feet, neck, jaw) have expanded hit areas outside clipPath
    const hitGroup = screen.getByTestId('small-segment-hit-targets');
    const handHit = hitGroup.querySelector('[data-hit-segment="DI|Right"]');
    expect(handHit).not.toBeNull();

    fireEvent.click(handHit!);

    const detail = screen.getByTestId('body-chart-detail');
    expect(detail.textContent).toContain('Right Hand / Fingers');

    // Tapping "Set as primary region" calls onSelectRegion with Wrist / Hand + Right
    fireEvent.click(within(detail).getByRole('button', { name: 'Set as primary region' }));
    expect(onSelectRegion).toHaveBeenCalledWith('Wrist / Hand', 'Right');

    // Feet & neck hit targets also exist
    expect(container.querySelector('[data-hit-segment="PE|Left"]')).not.toBeNull();
    expect(container.querySelector('[data-hit-segment="CL|N/A"]')).not.toBeNull();
    expect(container.querySelector('[data-hit-segment="CP|N/A"]')).not.toBeNull();
  });

  it('derives shading from payload without mutating payload', () => {
    const payload = emptyPayloadV14();
    payload.chiefComplaint.anatomicalRegion = 'Knee';
    payload.chiefComplaint.side = 'Right';
    payload.chiefComplaint.primaryComplaint = ['Pain'];
    payload.history.surgeries = [{ region: 'Ankle / Foot', side: 'Left', detail: 'ORIF' }];

    const before = JSON.stringify(payload);
    const { container } = render(<SegmentedBodyChart payload={payload} readOnly={false} />);

    // Shading is rendered on right knee segment
    const kneePath = container.querySelector('path[data-segment="GE|Right"]');
    expect(kneePath?.getAttribute('fill')).toContain('rgba(');

    // Tapping another segment inspects it without mutating payload
    const neckHit = container.querySelector('[data-hit-segment="CL|N/A"]');
    fireEvent.click(neckHit!);

    expect(JSON.stringify(payload)).toBe(before);
  });
});
