import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useSession } from '@/app/useSession';
import { BrandMark } from '@/components/BrandMark';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { formatAmount } from '@/domain/money';
import { planPaymentService, type PlanPayment, type PlanPrice } from '@/services/planPaymentService';

const SUPPORT = 'support@theranet.in';
const PERIOD = { year: { name: 'Yearly', length: '1 year' }, month: { name: 'Monthly', length: '1 month' } } as const;

/**
 * How a clinic pays TheraNet for its plan (`/pay/<request id>`): opened after signing up from a plan on the website, from
 * "How to pay" in the app, and from the payment email and WhatsApp message. Works without a login. The payment happens in
 * the person's UPI app, so this page cannot know about it: TheraNet checks its bank and switches the plan on.
 */
export function PlanPaymentPage() {
  const { requestId } = useParams({ strict: false }) as { requestId: string };
  const { session } = useSession();
  const [payment, setPayment] = useState<PlanPayment | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    let live = true;
    setFailed(false);
    planPaymentService
      .details(requestId)
      .then((p) => live && setPayment(p))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [requestId]);
  useEffect(load, [load]);

  return (
    <main className="mx-auto min-h-screen max-w-sm space-y-5 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <BrandMark wordmark />
      {payment?.state === 'pay' ? (
        <Pay payment={payment} />
      ) : failed ? (
        <Message title="Couldn’t load the payment details">
          <p>Check your connection and try again.</p>
          <button type="button" className={btnPrimary} onClick={load}>
            Try again
          </button>
        </Message>
      ) : !payment ? (
        <p role="status" className="py-10 text-center text-sm text-[var(--muted)]">
          Loading…
        </p>
      ) : payment.state === 'ask' ? (
        <Message title="We’ll confirm your price">
          <p>Your request has reached us. We’ll email you the exact amount and how to pay it. Please don’t pay before then.</p>
        </Message>
      ) : payment.state === 'closed' ? (
        <Message title="Nothing to pay here">
          <p>
            This request is closed. If you paid and your plan isn’t on yet, write to <SupportLink />.
          </p>
        </Message>
      ) : (
        <Message title="This link doesn’t work">
          <p>
            Open the link from your email again, or write to <SupportLink />.
          </p>
        </Message>
      )}
      {session && (
        <Link to="/workspace" className={`${btnSecondary} block text-center`}>
          {payment?.state === 'pay' ? 'Not now, go to Workspace' : 'Go to Workspace'}
        </Link>
      )}
    </main>
  );
}

const SupportLink = () => (
  <a href={`mailto:${SUPPORT}`} className="font-medium text-[var(--teal)] underline underline-offset-2">
    {SUPPORT}
  </a>
);

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--ink)]">
      <h1 className="font-display text-lg font-semibold">{title}</h1>
      {children}
    </section>
  );
}

function Pay({ payment }: { payment: Extract<PlanPayment, { state: 'pay' }> }) {
  const [period, setPeriod] = useState(payment.choices[0].period);
  const price = payment.choices.find((c) => c.period === period) ?? payment.choices[0];
  const reference = `mailto:${SUPPORT}?subject=${encodeURIComponent(`Payment for ${payment.plan}: ${payment.clinic}`)}&body=${encodeURIComponent('UPI reference number: ')}`;
  return (
    <>
      <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div>
          <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Pay for TheraNet {payment.plan}</h1>
          <p className="text-sm text-[var(--muted)]">{payment.clinic}</p>
        </div>
        {payment.choices.length > 1 && (
          <div role="group" aria-label="How often you pay" className="grid grid-cols-2 gap-2">
            {payment.choices.map((c) => (
              <button
                key={c.period}
                type="button"
                aria-pressed={c.period === price.period}
                onClick={() => setPeriod(c.period)}
                className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-medium ${
                  c.period === price.period ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]' : 'border-[var(--border)] text-[var(--muted)]'
                }`}
              >
                {PERIOD[c.period].name}
              </button>
            ))}
          </div>
        )}
        <p className="font-display text-3xl font-semibold text-[var(--ink)]">
          {formatAmount(price.amountPaise)} <span className="text-sm font-normal text-[var(--muted)]">for {PERIOD[price.period].length}</span>
        </p>
        {/* A upi: link does nothing on a computer, so the button is for touch screens and the code leads elsewhere. */}
        <a href={price.upiUri} className={`${btnPrimary} hidden items-center justify-center text-base pointer-coarse:flex`}>
          Pay with a UPI app
        </a>
        <QrCode price={price} />
        <UpiId id={payment.upiId} name={payment.upiName} />
      </section>
      <section className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--ink)]">
        <h2 className="font-display text-base font-semibold">After you pay</h2>
        <p>Send us the 12-digit UPI reference number. We check the payment and switch {payment.plan} on. Until then you stay on your present plan.</p>
        <a href={reference} className={`${btnSecondary} inline-flex items-center`}>
          Email the reference number
        </a>
      </section>
    </>
  );
}

function QrCode({ price }: { price: PlanPrice }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setImage(null);
    void import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(price.upiUri, { width: 440, margin: 2 }))
      .then((url) => live && setImage(url))
      // The UPI ID below is enough to pay.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [price.upiUri]);
  if (!image) return null;
  return (
    <figure className="space-y-2 text-center">
      <img src={image} alt={`UPI QR code for ${formatAmount(price.amountPaise)}`} className="mx-auto h-52 w-52 rounded-lg border border-[var(--border)]" />
      <figcaption className="text-xs text-[var(--muted)]">
        <span className="hidden pointer-coarse:inline">Or scan this from another phone</span>
        <span className="pointer-coarse:hidden">Scan this with any UPI app on your phone</span>
      </figcaption>
    </figure>
  );
}

function UpiId({ id, name }: { id: string; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
      <div className="min-w-0 text-sm">
        <p className="text-xs text-[var(--muted)]">UPI ID</p>
        <p className="font-medium break-all text-[var(--ink)]">{id}</p>
        <p className="text-[var(--muted)]">{name}</p>
      </div>
      <button
        type="button"
        className={`${btnSecondary} shrink-0`}
        onClick={() => {
          void navigator.clipboard?.writeText(id).then(() => setCopied(true), () => {});
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}
