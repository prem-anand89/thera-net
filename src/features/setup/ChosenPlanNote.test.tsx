// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

let tier = 'lite';
vi.mock('@tanstack/react-router', () => ({ Link: (p: { params: { requestId: string }; children: React.ReactNode }) => <a href={`/pay/${p.params.requestId}`}>{p.children}</a> }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1', name: 'Apex' }) }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ tier, planPending: false }) }));
vi.mock('@/services/planRequestService', () => ({ planRequestService: { send: async () => 'r1' } }));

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
  expect(screen.getByRole('link', { name: 'How to pay' })).toHaveAttribute('href', '/pay/r1');
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
});

it.each(['yearly', 'monthly'])('says %s billing when it was chosen', async (billing) => {
  render(<ChosenPlanNote />);
  await requestChosenPlan({ id: 'c1', name: 'Apex' }, { chosen_plan: 'solo', chosen_billing: billing });
  expect(await screen.findByRole('status')).toHaveTextContent(`You chose Solo, billed ${billing}. You’re on Starter until it’s set up`);
});
