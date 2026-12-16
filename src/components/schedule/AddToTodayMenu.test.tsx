// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AddToTodayMenu } from './AddToTodayMenu';

describe('AddToTodayMenu', () => {
  it('opens a menu with Check in and Awaiting, and runs the picked one', () => {
    const onCheckIn = vi.fn();
    const onAwaiting = vi.fn();
    render(<AddToTodayMenu onCheckIn={onCheckIn} onAwaiting={onAwaiting} />);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Add to queue/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Check in/ }));
    expect(onCheckIn).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Add to queue/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Awaiting/ }));
    expect(onAwaiting).toHaveBeenCalledTimes(1);
  });
});
