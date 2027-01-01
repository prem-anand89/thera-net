import { useState } from 'react';
import { btnSecondary, Field, inputCls, pillDanger, SheetDialog } from '@/components/ui';
import { platformAdminService, type AdminClinic } from '@/services/platformAdminService';

const btnDelete = 'min-h-11 rounded-lg bg-[var(--rust)] px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50';

/** For a clinic nobody used. The server refuses one with any record, whatever this shows. */
export function DeleteClinic({ clinic: c, hasRecords, open, onOpen, onDeleted }: { clinic: AdminClinic; /** Undefined until it is known. */ hasRecords: boolean | undefined; open: boolean; onOpen: (open: boolean) => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = c.name.trim();
  if (c.patients > 0 || c.visits > 0) return <p className="text-xs text-[var(--muted)]">This clinic has patient records, so only its own admin can delete it, in Settings.</p>;
  if (hasRecords === undefined) return null;
  if (hasRecords) return <p className="text-xs text-[var(--muted)]">This clinic has other records, such as appointments, deleted patients or attendance, so only its own admin can delete it, in Settings.</p>;
  const close = () => {
    onOpen(false);
    setTyped('');
    setError(null);
  };
  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await platformAdminService.removeEmptyClinic(c.id, typed);
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--muted)]">This clinic has no records, so it can be deleted.</p>
        <button type="button" className={pillDanger} onClick={() => onOpen(true)}>
          Delete clinic
        </button>
      </div>
      {open && (
        <SheetDialog
          open
          title={`Delete ${name}?`}
          onClose={close}
          busy={busy}
          error={error}
          footer={
            <>
              <button type="button" className={btnSecondary} disabled={busy} onClick={close}>
                Cancel
              </button>
              <button type="button" className={btnDelete} disabled={busy || typed.trim().toLowerCase() !== name.toLowerCase()} onClick={() => void remove()}>
                {busy ? 'Deleting…' : 'Delete clinic'}
              </button>
            </>
          }
        >
          <div className="space-y-4 text-sm text-[var(--ink)]">
            <p>Its services, staff list, settings and plan are permanently deleted. This cannot be undone.</p>
            <p>Its people keep their logins, and appear under No clinic if they have no other clinic.</p>
            <Field label={`Type ${name} to confirm`}>
              <input type="text" className={inputCls} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          </div>
        </SheetDialog>
      )}
    </>
  );
}
