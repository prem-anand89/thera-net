// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const signUp = vi.fn();
const resend = vi.fn();
const signInWithPassword = vi.fn();
vi.mock('@/lib/env', () => ({ hasSupabaseConfig: true }));
vi.mock('@/app/UnsyncedNotice', () => ({ UnsyncedNotice: () => null }));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    auth: {
      signUp: (...a: unknown[]) => signUp(...a),
      resend: (...a: unknown[]) => resend(...a),
      signInWithPassword: (...a: unknown[]) => signInWithPassword(...a),
      signInWithOAuth: vi.fn(async () => ({ error: null })),
    },
  }),
}));

vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/services/planRequestService', () => ({ planRequestService: {} }));

import { WEBSITE_URL } from '@/lib/website';
import { captureSignupLink } from './chosenPlan';
import { LoginPage } from './LoginPage';

const EMAIL = 'new.therapist@example.com';
const confirmUrl = `${window.location.origin}/workspace`;

function openSignup() {
  render(<LoginPage />);
  fireEvent.click(screen.getByRole('button', { name: /Sign up$/ }));
}

function submitSignup(email = EMAIL) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret123' } });
  fireEvent.change(screen.getByLabelText('Confirm Password'), { target: { value: 'secret123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign up' }));
}

beforeEach(() => {
  signUp.mockReset().mockResolvedValue({ data: { user: { id: 'u1', identities: [{ id: 'i1' }] }, session: null }, error: null });
  resend.mockReset().mockResolvedValue({ data: {}, error: null });
  signInWithPassword.mockReset();
  localStorage.clear();
});
afterEach(cleanup);

describe('LoginPage sign-up', () => {
  it('after sign-up asks to confirm the email, names the address, and does not say "sign in"', async () => {
    openSignup();
    submitSignup();
    expect(await screen.findByText('Check your email')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && Boolean(el.textContent?.includes(`We sent a link to ${EMAIL}. Open it`)))).toBeInTheDocument();
    expect(screen.getByText(/Spam/)).toBeInTheDocument();
    expect(screen.queryByText(/Account created! Sign in/)).not.toBeInTheDocument();
  });

  it('links to the Terms and Privacy Policy in a new tab, so the form is not lost', () => {
    openSignup();
    expect(screen.getByText(/By signing up, you agree/)).toHaveTextContent('By signing up, you agree to our Terms and Privacy Policy.');
    for (const [name, path] of [['Terms', '/terms/'], ['Privacy Policy', '/privacy/']]) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', WEBSITE_URL + path);
      expect(link).toHaveAttribute('target', '_blank');
    }
  });

  it('says the same under Google on the Sign in page, which also signs a new person up', () => {
    render(<LoginPage />);
    expect(screen.getByText(/By continuing with Google/)).toHaveTextContent('By continuing with Google, you agree to our Terms and Privacy Policy.');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', `${WEBSITE_URL}/terms/`);
  });

  it('the confirmation link returns to this app', async () => {
    openSignup();
    submitSignup();
    await screen.findByText('Check your email');
    expect(signUp).toHaveBeenCalledWith({ email: EMAIL, password: 'secret123', options: { emailRedirectTo: confirmUrl } });
  });

  it('can resend the email from the same screen', async () => {
    openSignup();
    submitSignup();
    fireEvent.click(await screen.findByRole('button', { name: 'Resend email' }));
    await waitFor(() =>
      expect(resend).toHaveBeenCalledWith({ type: 'signup', email: EMAIL, options: { emailRedirectTo: confirmUrl } })
    );
    expect(await screen.findByText(/Sent again/)).toBeInTheDocument();
  });

  it('"Wrong address?" goes back to the form with the address kept', async () => {
    openSignup();
    submitSignup();
    fireEvent.click(await screen.findByRole('button', { name: /Wrong address/ }));
    expect(screen.getByLabelText('Email')).toHaveValue(EMAIL);
  });

  it('an address that already has an account says so instead of pretending an email was sent', async () => {
    signUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [] }, session: null }, error: null });
    openSignup();
    submitSignup();
    expect(await screen.findByText(/already has an account/)).toBeInTheDocument();
    expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
  });

  it('when the project does not require confirmation (a session comes back), no email screen is shown', async () => {
    signUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [{ id: 'i1' }] }, session: { access_token: 't' } }, error: null });
    openSignup();
    submitSignup();
    await waitFor(() => expect(signUp).toHaveBeenCalled());
    expect(screen.queryByText('Check your email')).not.toBeInTheDocument();
  });
});

describe('LoginPage from a "Choose a plan" link on the website', () => {
  it('opens on sign-up, says what was chosen, and keeps the plan with the account', async () => {
    captureSignupLink('?signup=1&plan=solo');
    render(<LoginPage />);
    expect(screen.getByText(/You chose/)).toHaveTextContent('You chose Solo. You’ll start on Starter, free, and we’ll set up Solo with you.');
    submitSignup();
    await screen.findByText('Check your email');
    expect(signUp).toHaveBeenCalledWith({
      email: EMAIL,
      password: 'secret123',
      options: { emailRedirectTo: confirmUrl, data: { chosen_plan: 'solo' } },
    });
  });

  it('keeps yearly or monthly with the account too', async () => {
    captureSignupLink('?signup=1&plan=solo&billing=yearly');
    render(<LoginPage />);
    submitSignup();
    await screen.findByText('Check your email');
    expect(signUp.mock.calls[0][0].options.data).toEqual({ chosen_plan: 'solo', chosen_billing: 'yearly' });
  });

  it('the Starter link opens sign-up without mentioning a plan', () => {
    captureSignupLink('?signup=1&plan=lite');
    render(<LoginPage />);
    expect(screen.getByLabelText('Confirm Password')).toBeInTheDocument();
    expect(screen.queryByText(/You chose/)).toBeNull();
  });

  it('shows Sign in as usual the next time', () => {
    captureSignupLink('?signup=1&plan=solo');
    render(<LoginPage />);
    cleanup();
    render(<LoginPage />);
    expect(screen.queryByLabelText('Confirm Password')).toBeNull();
  });
});

describe('LoginPage after a dead confirmation link', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('says why, once', () => {
    window.history.replaceState(null, '', '/workspace#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
    render(<LoginPage />);
    expect(screen.getByText(/expired or was already used/)).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    cleanup();
    render(<LoginPage />);
    expect(screen.queryByText(/expired or was already used/)).not.toBeInTheDocument();
  });
});
