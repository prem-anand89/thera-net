import { Component, useEffect, useState, type ReactNode } from 'react';
import { reportError } from '@/lib/errorReporting';
import { isReloadingForNewVersion, isStaleChunkError, RELOAD_WAIT_MS, reloadForNewVersion } from './appUpdate';
import { btnPrimary } from '@/components/ui';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Last-resort catch for render-time crashes. Without this, a bug in any
 * component turns the whole app into a blank white screen — the single
 * worst outcome for a non-technical user with no console to check.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <CaughtError error={this.state.error} context="react-render" />;
    }
    return this.props.children;
  }
}

export function ErrorFallbackUI() {
  return (
    <div className="mx-auto mt-24 max-w-md space-y-3 rounded-[10px] border border-[var(--rust)] bg-[var(--rust-light)] p-6 text-center text-sm text-[var(--rust-text)]">
      <p className="text-base font-medium">Something went wrong.</p>
      <p>
        Try reloading the page. If it keeps happening, tell your admin — nothing you've saved
        has been lost.
      </p>
      <button type="button" className={`${btnPrimary} w-full`} onClick={() => location.reload()}>
        Reload
      </button>
    </div>
  );
}

function UpdatingUI() {
  return (
    <div role="status" className="mx-auto mt-24 max-w-md space-y-1 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--muted)]">
      <p className="text-base font-medium text-[var(--ink)]">Updating TheraNet</p>
      <p>The page will open again in a moment.</p>
    </div>
  );
}

/**
 * A screen of the old version that is no longer there reloads the page into the new one: say so, and mail nobody. A page
 * that is still here after that wait, and every other error, shows the error screen and is reported.
 */
function CaughtError({ error, context }: { error: Error; context: string }) {
  const [updating, setUpdating] = useState(() => isReloadingForNewVersion() || (isStaleChunkError(error) && reloadForNewVersion()));
  useEffect(() => {
    if (!updating) {
      reportError(error, context);
      return;
    }
    const timer = setTimeout(() => setUpdating(false), RELOAD_WAIT_MS + 100);
    return () => clearTimeout(timer);
  }, [error, context, updating]);

  return updating ? <UpdatingUI /> : <ErrorFallbackUI />;
}

export function RouterErrorFallback({ error }: { error: Error }) {
  return <CaughtError error={error} context="router-error" />;
}
