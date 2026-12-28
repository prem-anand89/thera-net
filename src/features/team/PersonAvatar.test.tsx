// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ publicTherapistPhotoUrl: (path: string) => `https://files.test/${path}` }));
const { PersonAvatar } = await import('./PersonAvatar');
afterEach(cleanup);

describe('PersonAvatar', () => {
  it('shows the photo, and the initials without one or when it cannot load', () => {
    const { container, rerender } = render(<PersonAvatar name="Asha Nair" />);
    expect(container).toHaveTextContent('AN');
    rerender(<PersonAvatar name="Asha Nair" photoPath="a.jpg" />);
    const img = container.querySelector('img')!;
    expect(img).toHaveAttribute('src', 'https://files.test/a.jpg');
    fireEvent.error(img);
    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('AN');
  });
});
