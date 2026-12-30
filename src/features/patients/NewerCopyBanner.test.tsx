// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ConsultationNote } from '@/domain/types';
import { NewerCopyBanner } from './NewerCopyBanner';

afterEach(cleanup);
const newer = { id: 'n1', updatedAt: '2026-12-30T12:00:00Z' } as ConsultationNote;

it('says when, in the clinic zone, and offers both copies only when something here is unsaved', () => {
  const onOpen = vi.fn();
  const onKeepMine = vi.fn();
  const { rerender } = render(<NewerCopyBanner newer={newer} hasChanges zone="Asia/Kolkata" onOpen={onOpen} onKeepMine={onKeepMine} />);
  expect(screen.getByRole('alert').textContent).toContain('at 17:30');
  fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }));
  expect(onKeepMine).toHaveBeenCalledTimes(1);
  rerender(<NewerCopyBanner newer={newer} hasChanges={false} zone="Asia/Kolkata" onOpen={onOpen} onKeepMine={onKeepMine} />);
  expect(screen.queryByRole('button', { name: 'Keep mine' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open the newer copy' }));
  expect(onOpen).toHaveBeenCalledTimes(1);
});
