import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { btnPrimary, btnSecondary, Field, inputCls, Pill, segBtn, segGroup, SheetDialog } from '@/components/ui';
import { formatAmount } from '@/domain/money';
import { repos } from '@/services';

/**
 * A visit to try before there is a patient: the clinic's own services and prices, a sample patient, and what would follow.
 * It lives only in this window: nothing is saved, sent or counted.
 */
export function PracticeVisitSheet({ onClose, onTried }: { onClose: () => void; onTried: () => void }) {
  const clinic = useClinic();
  const bills = useEntitlements(clinic.id).can('invoicing');
  const catalog = useLiveQuery(() => repos.catalog.list(clinic.id), [clinic.id]);
  const services = (catalog ?? []).filter((s) => s.active !== false);
  const [picked, setPicked] = useState('');
  const [paid, setPaid] = useState(true);
  const [saved, setSaved] = useState(false);
  const service = services.find((s) => s.id === picked) ?? services[0];
  const charges = clinic.chargesPatients !== false && Boolean(service?.basePricePaise);
  return (
    <SheetDialog
      open
      title={saved ? 'This is what a visit gives you' : 'Practice visit'}
      onClose={onClose}
      footer={
        saved ? (
          <>
            <button type="button" className={btnSecondary} onClick={onClose}>
              Close
            </button>
            <Link to="/visits/new" search={{ from: '/workspace', fromSetup: true }} className={`${btnPrimary} inline-flex items-center justify-center`}>
              Log a real visit
            </Link>
          </>
        ) : (
          <>
            <button type="button" className={btnSecondary} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={btnPrimary}
              disabled={!service}
              onClick={() => {
                setSaved(true);
                onTried();
              }}
            >
              Save practice visit
            </button>
          </>
        )
      }
    >
      {saved && service ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-[var(--border)] px-4 py-3 text-sm">
            <p className="flex items-center justify-between gap-2 font-semibold text-[var(--ink)]">
              Sample patient {charges && <Pill tone={paid ? 'green' : 'amber'}>{paid ? 'Paid' : 'Due'}</Pill>}
            </p>
            <p className="text-[var(--muted)]">
              {service.name}
              {charges && ` · ${formatAmount(service.basePricePaise)}`}
            </p>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-[var(--ink)]">
            <li>The visit is on your Workspace, under today’s visits.</li>
            {charges && <li>{paid ? 'The payment is counted in the day’s collection.' : 'The amount stays due until you collect it.'}</li>}
            <li>From there you write the note{charges && bills && ' and give the bill'}.</li>
          </ul>
          <p className="text-xs text-[var(--muted)]">This was only practice. Nothing was saved.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <Field label="Patient">
            <input type="text" className={inputCls} value="Sample patient" readOnly />
          </Field>
          <Field label="Service">
            <select className={inputCls} value={service?.id ?? ''} onChange={(e) => setPicked(e.target.value)}>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {clinic.chargesPatients !== false && s.basePricePaise > 0 ? ` · ${formatAmount(s.basePricePaise)}` : ''}
                </option>
              ))}
            </select>
          </Field>
          {catalog && services.length === 0 && <p className="text-sm text-[var(--muted)]">Add a service first, in Clinic settings, Services & treatments.</p>}
          {charges && (
            <div role="group" aria-label="Payment" className={segGroup}>
              <button type="button" aria-pressed={paid} className={segBtn(paid)} onClick={() => setPaid(true)}>
                Paid
              </button>
              <button type="button" aria-pressed={!paid} className={segBtn(!paid)} onClick={() => setPaid(false)}>
                Pay later
              </button>
            </div>
          )}
          <p className="text-xs text-[var(--muted)]">For practice only. Nothing is saved.</p>
        </div>
      )}
    </SheetDialog>
  );
}
