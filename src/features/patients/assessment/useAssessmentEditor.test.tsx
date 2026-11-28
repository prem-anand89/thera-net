// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Patient, Therapist, Visit } from '@/domain/types';

let mockMyTherapistId: string | null = null;
let mockTherapists: Therapist[] = [];
let mockVisit: Visit | undefined;

vi.mock('@tanstack/react-router', () => ({
  useBlocker: () => undefined,
}));

vi.mock('@/app/clinicContext', () => ({
  useClinic: () => ({ id: 'c1', name: 'Test Clinic', timezone: 'Asia/Kolkata' }),
}));

vi.mock('@/app/usePermissions', () => ({
  usePermissions: () => ({ canViewClinicalNotes: true, canPrintNotes: true }),
}));

vi.mock('@/app/useWorkspaceScope', () => ({
  useWorkspaceScope: () => ({ myTherapistId: mockMyTherapistId }),
}));

vi.mock('@/lib/unsavedWork', () => ({
  useUnsavedWorkProbe: () => undefined,
}));

vi.mock('dexie-react-hooks', async () => {
  const React = await import('react');
  return {
    useLiveQuery: <T,>(querier: () => Promise<T> | T, deps: unknown[]) => {
      const [val, setVal] = React.useState<T | undefined>(undefined);
      React.useEffect(() => {
        let active = true;
        void Promise.resolve(querier()).then((res) => {
          if (active) setVal(res);
        });
        return () => {
          active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, deps);
      return val;
    },
  };
});

vi.mock('@/services', () => ({
  repos: {
    patients: {
      get: async () =>
        ({ id: 'p1', clinicId: 'c1', name: 'Test Patient', mrno: '001' }) as unknown as Patient,
    },
    therapists: {
      list: async () => mockTherapists,
    },
    consultationNotes: {
      get: async () => undefined,
      getOpenDraft: async () => undefined,
      listByPatient: async () => [],
      listByClinic: async () => [],
    },
    visits: {
      get: async () => mockVisit,
    },
  },
  consultationNoteService: {
    getOrCreateActiveEnrollment: async () => ({ id: 'enr-1' }),
    heavyModeFor: async () => 'initial',
    saveAssessmentV14: vi.fn(),
  },
}));

import { useAssessmentEditor } from './useAssessmentEditor';

function Harness({ visitId = null }: { visitId?: string | null }) {
  const editor = useAssessmentEditor({
    patientId: 'p1',
    visitId,
    appointmentId: null,
    onSaved: () => {},
  });
  return <div data-testid="therapist-id">{editor.therapistId}</div>;
}

const twoTherapists: Therapist[] = [
  { id: 'th-1', clinicId: 'c1', name: 'Dr First', active: true } as Therapist,
  { id: 'th-2', clinicId: 'c1', name: 'Dr Second', active: true } as Therapist,
];

describe('useAssessmentEditor default therapist (P1.2)', () => {
  beforeEach(() => {
    mockTherapists = twoTherapists;
    mockMyTherapistId = null;
    mockVisit = undefined;
  });

  afterEach(cleanup);

  it('prefers the signed-in therapist (myTherapistId) when present in therapists list', async () => {
    mockMyTherapistId = 'th-2';
    render(<Harness />);
    expect(await screen.findByText('th-2')).toBeInTheDocument();
  });

  it('falls back to therapists[0].id when myTherapistId is null', async () => {
    mockMyTherapistId = null;
    render(<Harness />);
    expect(await screen.findByText('th-1')).toBeInTheDocument();
  });

  it('falls back to therapists[0].id when myTherapistId is not in the loaded therapists list', async () => {
    mockMyTherapistId = 'th-missing';
    render(<Harness />);
    expect(await screen.findByText('th-1')).toBeInTheDocument();
  });

  it('keeps the linked visit therapist when a linked visit exists', async () => {
    mockMyTherapistId = 'th-2';
    mockVisit = { id: 'v1', therapistId: 'th-1' } as Visit;
    render(<Harness visitId="v1" />);
    expect(await screen.findByText('th-1')).toBeInTheDocument();
  });
});
