// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

let tier = 'lite';
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Apex' }) }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ tier, planPending: false }) }));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { send: async () => {} } }));

import { db } from '@/lib/db';
import { requestChosenPlan } from '@/features/auth/chosenPlan';
import { ChosenPlanNote } from './ChosenPlanNote';

beforeEach(async () => {
  tier = 'lite';
  await db.meta.clear();
});
afterEach(cleanup);

it('says what was chosen and what they are on, until Got it', async () => {
  render(<ChosenPlanNote />);
  expect(screen.queryByRole('status')).toBeNull();
  await requestChosenPlan({ id: 'c1', name: 'Apex' }, { chosen_plan: 'clinic' });
  expect(await screen.findByRole('status')).toHaveTextContent('You chose Practice. You’re on Starter until it’s set up, and we’ll contact you.');
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
});
