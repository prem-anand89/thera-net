// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyPayloadV14 } from '@/domain/assessment/catalogs';
import type { AssessmentPayloadV14, BodyChartMarkV14, RegionKey, Side } from '@/domain/assessment/payload';
import { SegmentedBodyChart } from './SegmentedBodyChart';

afterEach(cleanup);

function InteractiveHarness({
  initial,
  readOnly = false,
  isPhone = false,
  today = '2026-11-24',
  onHistoryOpened,
}: {
  initial?: AssessmentPayloadV14;
  readOnly?: boolean;
  isPhone?: boolean;
  today?: string;
  onHistoryOpened?: () => void;
}) {
  const [payload, setPayload] = useState<AssessmentPayloadV14>(() => initial ?? emptyPayloadV14());
  return (
    <div>
      <SegmentedBodyChart
        payload={payload}
        readOnly={readOnly}
        isPhone={isPhone}
        today={today}
        onSelectRegion={(region: RegionKey, side?: Side) =>
          setPayload((prev) => ({
            ...prev,
            chiefComplaint: {
              ...prev.chiefComplaint,
              anatomicalRegion: region,
              ...(side ? { side } : {}),
            },
          }))
        }
        onAddSecondary={(region: RegionKey, side?: Side) =>
          setPayload((prev) => ({
            ...prev,
            chiefComplaint: {
              ...prev.chiefComplaint,
              secondaryComplaints: [
                ...(prev.chiefComplaint.secondaryComplaints ?? []),
                {
                  id: `sec-${(prev.chiefComplaint.secondaryComplaints?.length ?? 0) + 1}`,
                  region,
                  ...(side ? { side } : {}),
                },
              ],
            },
          }))
        }
        onAddHistory={(kind, region, side) => {
          setPayload((prev) => {
            const row = { region, ...(side ? { side } : {}) };
            return {
              ...prev,
              history:
                kind === 'surgery'
                  ? { ...prev.history, surgeries: [...(prev.history.surgeries ?? []), row] }
                  : { ...prev.history, traumas: [...(prev.history.traumas ?? []), row] },
            };
          });
          onHistoryOpened?.();
        }}
        onSetMark={(mark: BodyChartMarkV14) =>
          setPayload((prev) => ({
            ...prev,
            bodyChart: {
              ...prev.bodyChart,
              segments: [
                ...(prev.bodyChart?.segments ?? []).filter((m) => m.segment !== mark.segment),
                mark,
              ],
            },
          }))
        }
        onRemoveMark={(segment: string) =>
          setPayload((prev) => {
            const next = (prev.bodyChart?.segments ?? []).filter((m) => m.segment !== segment);
            const rest = { ...prev.bodyChart };
            if (next.length > 0) rest.segments = next;
            else delete rest.segments;
            return { ...prev, bodyChart: rest };
          })
        }
      />
      <pre data-testid="payload-json">{JSON.stringify(payload)}</pre>
    </div>
  );
}

describe('SegmentedBodyChart (P3 slices 3 & 5)', () => {
  it('opens Enlarge overlay, closes via Close button and Escape, and returns focus to Enlarge button', () => {
    const payload = emptyPayloadV14();
    render(<SegmentedBodyChart payload={payload} readOnly={false} isPhone={false} />);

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
      <SegmentedBodyChart
        payload={payload}
        readOnly={false}
        isPhone={false}
        onSelectRegion={onSelectRegion}
      />,
    );

    const hitGroup = screen.getByTestId('small-segment-hit-targets');
    const handHit = hitGroup.querySelector('[data-hit-segment="DI|Right"]');
    expect(handHit).not.toBeNull();

    fireEvent.click(handHit!);

    const detail = screen.getByTestId('body-chart-detail');
    expect(detail.textContent).toContain('Right Hand / Fingers');

    fireEvent.click(within(detail).getByRole('button', { name: 'Set as primary' }));
    expect(onSelectRegion).toHaveBeenCalledWith('Wrist / Hand', 'Right');

    expect(container.querySelector('[data-hit-segment="PE|Left"]')).not.toBeNull();
    expect(container.querySelector('[data-hit-segment="CL|N/A"]')).not.toBeNull();
    expect(container.querySelector('[data-hit-segment="CP|N/A"]')).not.toBeNull();

    // Hovering over expanded hit areas (head, hand, foot) highlights the underlying clipped segment path
    for (const segKey of ['CP|N/A', 'DI|Right', 'PE|Left']) {
      const hit = container.querySelector(`[data-hit-segment="${segKey}"][data-hit-view="front"]`)!;
      const path = container.querySelector(`path[data-segment="${segKey}"][data-view="front"]`)!;
      fireEvent.mouseEnter(hit);
      expect(path.getAttribute('data-hovered')).toBe('true');
      expect(path.getAttribute('class')).toContain('fill-[var(--teal)]/20');
      fireEvent.mouseLeave(hit);
      expect(path.getAttribute('data-hovered')).toBeNull();
    }
  });

  it('derives shading from payload without mutating payload', () => {
    const payload = emptyPayloadV14();
    payload.chiefComplaint.anatomicalRegion = 'Knee';
    payload.chiefComplaint.side = 'Right';
    payload.chiefComplaint.primaryComplaint = ['Pain'];
    payload.history.surgeries = [{ region: 'Ankle / Foot', side: 'Left', detail: 'ORIF' }];

    const before = JSON.stringify(payload);
    const { container } = render(
      <SegmentedBodyChart payload={payload} readOnly={false} isPhone={false} today="2026-11-24" />,
    );

    const kneePath = container.querySelector('path[data-segment="GE|Right"]');
    expect(kneePath?.getAttribute('fill')).toMatch(/^rgb\(/);

    const neckHit = container.querySelector('[data-hit-segment="CL|N/A"]');
    fireEvent.click(neckHit!);

    expect(JSON.stringify(payload)).toBe(before);
  });

  it('renders fills, surgery/injury patterns, and finding dots from chartLayers, and each layer switch hides only its layer', () => {
    const payload = emptyPayloadV14();
    payload.chiefComplaint.anatomicalRegion = 'Knee';
    payload.chiefComplaint.side = 'Right';
    payload.chiefComplaint.primaryComplaint = ['Pain'];
    payload.chiefComplaint.secondaryComplaints = [
      { id: 'sec-1', region: 'Hip', side: 'Left', symptoms: ['Stiffness'] },
    ];
    payload.bodyChart = {
      marks: [],
      segments: [{ segment: 'PE|Right', symptom: 'Numbness/tingling', note: 'Dorsum' }],
    };
    payload.history.surgeries = [
      { region: 'Shoulder', side: 'Left', date: '2025-05', detail: 'Rotator cuff repair' },
    ];
    payload.history.traumas = [
      { region: 'Ankle / Foot', side: 'Left', date: '2018', detail: 'Ankle sprain' },
    ];
    payload.objective.rom = [
      { movement: 'Flexion', side: 'R', active: 110, painful: true, unit: 'deg' },
    ];
    payload.objective.strength = [{ muscle: 'Quadriceps', side: 'R', grade: '4' }];

    const { container } = render(
      <SegmentedBodyChart payload={payload} readOnly={false} isPhone={false} today="2026-11-24" />,
    );

    const kneeFront = container.querySelector('path[data-segment="GE|Right"][data-view="front"]')!;
    expect(kneeFront.getAttribute('data-fill-symptom')).toBe('Pain');
    expect(kneeFront.getAttribute('data-fill-strength')).toBe('primary');
    expect(kneeFront.getAttribute('data-primary')).toBe('true');
    expect(kneeFront.getAttribute('data-findings')).toBe('2');
    const kneeBadge = container.querySelector('g[data-finding-badge="GE|Right"]');
    expect(kneeBadge).not.toBeNull();
    expect(kneeBadge?.querySelector('text')?.textContent).toBe('2');

    const hipFront = container.querySelector('path[data-segment="CX|Left"][data-view="front"]')!;
    expect(hipFront.getAttribute('data-fill-symptom')).toBe('Stiffness');
    expect(hipFront.getAttribute('data-fill-strength')).toBe('current');

    const footFront = container.querySelector('path[data-segment="PE|Right"][data-view="front"]')!;
    expect(footFront.getAttribute('data-fill-symptom')).toBe('Numbness/tingling');
    expect(footFront.getAttribute('data-fill-strength')).toBe('current');

    const shoulderFront = container.querySelector(
      'path[data-segment="HU|Left"][data-view="front"]',
    )!;
    expect(shoulderFront.getAttribute('data-history')).toBe('surgery:recent');
    expect(
      container.querySelector('path[data-history-overlay="HU|Left"][data-history-pattern="surgery"]'),
    ).not.toBeNull();

    const ankleFront = container.querySelector('path[data-segment="TA|Left"][data-view="front"]')!;
    expect(ankleFront.getAttribute('data-history')).toBe('injury:older');
    expect(
      container.querySelector('path[data-history-overlay="TA|Left"][data-history-pattern="injury"]'),
    ).not.toBeNull();

    const detail = screen.getByTestId('body-chart-detail');
    expect(detail.textContent).toContain('Complaint:');
    expect(detail.textContent).toContain('Finding:');

    const switches = screen.getByTestId('body-chart-layer-switches');
    const compSwitch = within(switches).getByRole('button', { name: 'Complaints & past pain' });
    fireEvent.click(compSwitch);
    expect(
      container.querySelector('path[data-segment="GE|Right"][data-view="front"]')!.getAttribute(
        'data-fill-symptom',
      ),
    ).toBeNull();
    expect(container.querySelector('path[data-history-overlay="HU|Left"]')).not.toBeNull();
    expect(container.querySelector('g[data-finding-badge="GE|Right"]')?.querySelector('text')?.textContent).toBe('2');
    fireEvent.click(compSwitch);

    const histSwitch = within(switches).getByRole('button', { name: 'Surgery & injury' });
    fireEvent.click(histSwitch);
    expect(container.querySelector('[data-testid="chart-history-layer"]')).toBeNull();
    expect(
      container.querySelector('path[data-segment="HU|Left"][data-view="front"]')!.getAttribute(
        'data-history',
      ),
    ).toBeNull();
    expect(
      container.querySelector('path[data-segment="GE|Right"][data-view="front"]')!.getAttribute(
        'data-fill-symptom',
      ),
    ).toBe('Pain');
    expect(container.querySelector('g[data-finding-badge="GE|Right"]')?.querySelector('text')?.textContent).toBe('2');
    fireEvent.click(histSwitch);

    const findSwitch = within(switches).getByRole('button', { name: 'Key findings' });
    fireEvent.click(findSwitch);
    expect(container.querySelector('[data-testid="chart-findings-layer"]')).toBeNull();
    expect(
      container.querySelector('path[data-segment="GE|Right"][data-view="front"]')!.getAttribute(
        'data-findings',
      ),
    ).toBeNull();
    expect(
      container.querySelector('path[data-segment="GE|Right"][data-view="front"]')!.getAttribute(
        'data-fill-symptom',
      ),
    ).toBe('Pain');
    expect(container.querySelector('path[data-history-overlay="HU|Left"]')).not.toBeNull();
  });

  it('supports all four segment actions (primary, secondary, history, mark/remove) and disables all when readOnly', () => {
    const onHistoryOpened = vi.fn();
    const { container, unmount } = render(
      <InteractiveHarness onHistoryOpened={onHistoryOpened} />,
    );

    fireEvent.click(container.querySelector('path[data-segment="CX|Left"][data-view="front"]')!);
    const detail = screen.getByTestId('body-chart-detail');

    fireEvent.click(within(detail).getByRole('button', { name: '+ Secondary complaint' }));
    let p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.chiefComplaint.secondaryComplaints).toHaveLength(1);
    expect(p.chiefComplaint.secondaryComplaints?.[0]).toMatchObject({
      region: 'Hip',
      side: 'Left',
    });

    fireEvent.click(within(detail).getByRole('button', { name: '+ Past surgery / injury' }));
    fireEvent.click(within(detail).getByRole('button', { name: 'Surgery' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.history.surgeries).toEqual([{ region: 'Hip', side: 'Left' }]);
    expect(onHistoryOpened).toHaveBeenCalledTimes(1);

    fireEvent.click(container.querySelector('path[data-segment="LU|N/A"][data-view="front"]')!);
    fireEvent.click(within(detail).getByRole('button', { name: 'Mark symptom here' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Mark symptom' })).getByRole('button', {
        name: 'Swelling',
      }),
    );
    fireEvent.change(screen.getByLabelText('Mark symptom note'), {
      target: { value: 'Paraspinal fullness' },
    });
    fireEvent.click(within(detail).getByRole('button', { name: 'Save' }));

    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.bodyChart.segments).toEqual([
      { segment: 'LU|N/A', symptom: 'Swelling', note: 'Paraspinal fullness' },
    ]);

    fireEvent.click(within(detail).getByRole('button', { name: 'Remove mark' }));
    p = JSON.parse(screen.getByTestId('payload-json').textContent!) as AssessmentPayloadV14;
    expect(p.bodyChart.segments).toBeUndefined();
    unmount();

    const roPayload = emptyPayloadV14();
    roPayload.chiefComplaint.anatomicalRegion = 'Knee';
    roPayload.chiefComplaint.side = 'Right';
    roPayload.bodyChart = {
      marks: [],
      segments: [{ segment: 'GE|Right', symptom: 'Pain' }],
    };
    render(<InteractiveHarness initial={roPayload} readOnly />);
    const roDetail = screen.getByTestId('body-chart-detail');
    expect(
      (within(roDetail).getByRole('button', { name: 'Set as primary' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (within(roDetail).getByRole('button', { name: '+ Secondary complaint' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        within(roDetail).getByRole('button', {
          name: '+ Past surgery / injury',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (within(roDetail).getByRole('button', { name: 'Mark symptom here' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (within(roDetail).getByRole('button', { name: 'Remove mark' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('shows Front / Back single-figure toggle with inactive side count on phones and never mutates payload', () => {
    const payload = emptyPayloadV14();
    payload.chiefComplaint.anatomicalRegion = 'Knee';
    payload.chiefComplaint.side = 'Right';
    payload.chiefComplaint.primaryComplaint = ['Pain'];
    payload.history.surgeries = [{ region: 'Shoulder', side: 'Left', date: '2025-01' }];
    const before = JSON.stringify(payload);

    const { container } = render(
      <SegmentedBodyChart payload={payload} readOnly={false} isPhone today="2026-11-24" />,
    );

    const svg = container.querySelector('svg[data-chart-view]')!;
    expect(svg.getAttribute('data-chart-view')).toBe('front');
    expect(container.querySelectorAll('path[data-view="front"]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('path[data-view="back"]')).toHaveLength(0);

    const toggleGroup = screen.getByRole('group', { name: 'Body chart view' });
    const backBtn = within(toggleGroup).getByRole('button', { name: 'Back · 3' });
    fireEvent.click(backBtn);

    expect(container.querySelector('svg[data-chart-view]')!.getAttribute('data-chart-view')).toBe(
      'back',
    );
    expect(container.querySelectorAll('path[data-view="back"]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('path[data-view="front"]')).toHaveLength(0);
    expect(within(toggleGroup).getByRole('button', { name: 'Front · 3' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '⤢ Enlarge' }));
    const dialog = screen.getByRole('dialog', { name: 'Enlarged body chart' });
    expect(dialog.querySelector('svg[data-chart-view]')!.getAttribute('data-chart-view')).toBe(
      'both',
    );

    expect(JSON.stringify(payload)).toBe(before);
  });

  it('supports Both / Front / Back view switching on desktop and gives the detail card flexible height without vertical whitespace', () => {
    const payload = emptyPayloadV14();
    payload.chiefComplaint.anatomicalRegion = 'Knee';
    payload.chiefComplaint.side = 'Right';
    payload.chiefComplaint.primaryComplaint = ['Pain'];

    const { container } = render(
      <SegmentedBodyChart payload={payload} readOnly={false} isPhone={false} today="2026-11-24" />,
    );

    // Defaults to Both with tight aspect ratio (no wasted vertical void) and flex-1 detail card
    const svg = container.querySelector('svg[data-chart-view]')!;
    expect(svg.getAttribute('data-chart-view')).toBe('both');
    expect(svg.parentElement?.className).toContain('aspect-[595/472]');
    expect(screen.getByTestId('body-chart-detail').className).toContain('flex-1');

    // Clicking Front switches to front-only; Back switches to back-only; Both restores both figures
    const toggleGroup = screen.getByRole('group', { name: 'Body chart view' });
    fireEvent.click(within(toggleGroup).getByRole('button', { name: /^Front( · \d+)?$/ }));
    expect(container.querySelector('svg[data-chart-view]')!.getAttribute('data-chart-view')).toBe('front');
    // A single figure keeps its own proportions, so it fills the rail's width (owner: bigger single view)
    expect(container.querySelector('svg[data-chart-view]')!.parentElement?.className).toContain('aspect-[300/472]');
    expect(container.querySelectorAll('path[data-view="front"]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('path[data-view="back"]')).toHaveLength(0);

    fireEvent.click(within(toggleGroup).getByRole('button', { name: /^Back( · \d+)?$/ }));
    expect(container.querySelector('svg[data-chart-view]')!.getAttribute('data-chart-view')).toBe('back');
    expect(container.querySelectorAll('path[data-view="back"]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('path[data-view="front"]')).toHaveLength(0);

    fireEvent.click(within(toggleGroup).getByRole('button', { name: 'Both' }));
    expect(container.querySelector('svg[data-chart-view]')!.getAttribute('data-chart-view')).toBe('both');
    expect(container.querySelectorAll('path[data-view="front"]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('path[data-view="back"]').length).toBeGreaterThan(0);
  });
});
