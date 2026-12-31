// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WorkspaceFilter } from './WorkspaceFilter';

describe('WorkspaceFilter', () => {
  afterEach(cleanup);
  const names = () => screen.getAllByRole('option').map((o) => o.textContent);

  it('holds everyone, only mine and each therapist, and reports the pick', () => {
    const onChange = vi.fn();
    render(<WorkspaceFilter value="all" onChange={onChange} offerMine therapists={[{ id: 't2', name: 'Asha Rao' }]} />);
    expect(names()).toEqual(['All therapists', 'Only mine', 'Asha Rao']);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'mine' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 't2' } });
    expect(onChange.mock.calls).toEqual([['mine'], ['t2']]);
  });

  it('leaves out Only mine for someone who is not a therapist', () => {
    render(<WorkspaceFilter value="all" onChange={() => {}} offerMine={false} therapists={[{ id: 't2', name: 'Asha Rao' }]} />);
    expect(names()).toEqual(['All therapists', 'Asha Rao']);
  });
});
