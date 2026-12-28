import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useSession } from '@/app/useSession';
import { BrandLogo } from '@/components/BrandMark';
import { btnPrimary, btnSecondary, ErrorNote, inputCls } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import { planPaymentService, type PlanPayment, type PlanPrice, type SayPaidRefusal } from '@/services/planPaymentService';

const SUPPORT = 'support@theranet.in';
const PERIOD = { year: { name: 'Yearly', length: '1 year' }, month: { name: 'Monthly', length: '1 month' } } as const;

/**
 * How a clinic pays TheraNet for its plan (`/pay/<id>`): opened after signing up from a plan on the website, from "How to
 * pay" in the app, from the payment email and WhatsApp message, and from a clinic's own renewal link. Works without a login. The payment happens in
 * the person's UPI app, so this page cannot know about it: they come back, press "I have paid" and type the reference. The
 * plan is on from then, while TheraNet looks for the money in its bank.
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
      <BrandLogo height={30} />
      {payment?.state === 'pay' ? (
        <Pay requestId={requestId} payment={payment} onPaid={setPayment} />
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
      ) : payment.state === 'ask' && payment.renewal ? (
        <Message title="We’ll confirm your price">
          <p>
            Please write to <SupportLink /> to renew. We’ll send you the exact amount and how to pay it.
          </p>
        </Message>
      ) : payment.state === 'ask' ? (
        <Message title="We’ll confirm your price">
          <p>Your request has reached us. We’ll email you the exact amount and how to pay it. Please don’t pay before then.</p>
        </Message>
      ) : payment.state === 'checking' ? (
        <Message title={`TheraNet ${payment.plan} is on`}>
          <p>
            Thank you. {payment.clinic} can use everything in {payment.plan} now, until {formatDateDMY(payment.until)}.
          </p>
          <p>We’ll check the payment and email your receipt. If we can’t find it, we’ll email you and your old plan comes back. Nothing you’ve saved is deleted.</p>
        </Message>
      ) : payment.state === 'paid' ? (
        <Message title={`Paid until ${formatDateDMY(payment.until)}`}>
          <p>
            TheraNet {payment.plan} is on for {payment.clinic}. There’s nothing to pay now. This link will show your renewal closer to that date.
          </p>
        </Message>
      ) : payment.state === 'covered' ? (
        <Message title="Your credit covers this renewal">
          <p>
            TheraNet {payment.plan} for {payment.clinic} is paid until {formatDateDMY(payment.until)}. There’s nothing to pay. To renew with your credit, write to <SupportLink />.
          </p>
        </Message>
      ) : payment.state === 'coveredUpgrade' ? (
        <Message title="Your credit covers this plan">
          <p>
            There’s nothing to pay for TheraNet {payment.plan}. The unused part of what {payment.clinic} has already paid is enough. Your request has reached us, and we’ll switch the plan on.
          </p>
          <p>
            Questions? Write to <SupportLink />.
          </p>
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
        <Link to="/workspace" className={`${payment?.state === 'checking' ? btnPrimary : btnSecondary} flex items-center justify-center`}>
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

const REFUSED: Record<SayPaidRefusal, string> = {
  reference: 'Enter the 12 digits of the UPI reference number.',
  used: 'This number is already on another payment. Check the number and try again.',
  price: 'The price has changed since you opened this page, so we need to look at your payment. Email us the number.',
  blocked: 'We need to look at this payment first. Email us the number.',
  closed: 'This link is closed. Email us the number if your plan isn’t on yet.',
};

/** The second step: the reference number, and the plan is on. */
function SayPaid({ requestId, payment, price, email, onPaid, onBack }: { requestId: string; payment: Extract<PlanPayment, { state: 'pay' }>; price: PlanPrice; email: (reference: string) => string; onPaid: (p: PlanPayment) => void; onBack: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [byEmail, setByEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const digits = text.replace(/\D/g, '');

  async function send() {
    if (busy) return;
    if (digits.length !== 12) return setError(REFUSED.reference);
    setBusy(true);
    setError(null);
    try {
      const answer = await planPaymentService.sayPaid(requestId, price, digits);
      if (!('refused' in answer)) {
        onPaid(answer);
        window.scrollTo(0, 0);
        return;
      }
      setError(REFUSED[answer.refused] ?? REFUSED.blocked);
      setByEmail(answer.refused !== 'reference');
    } catch {
      setError('Couldn’t send it. Check your connection and try again. There’s no need to pay again.');
    }
    setBusy(false);
  }

  return (
    <form
      className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <div>
        <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Your UPI reference number</h1>
        <p className="text-sm text-[var(--muted)]">
          {formatAmount(price.amountPaise)} for TheraNet {payment.plan}, {payment.clinic}
        </p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="upi-reference" className="block text-sm font-medium text-[var(--ink)]">
          12-digit number
        </label>
        <input id="upi-reference" type="text" inputMode="numeric" autoComplete="off" autoFocus maxLength={20} aria-describedby="upi-reference-help" className={`${inputCls} text-lg tracking-wider`} value={text} onChange={(e) => { setText(e.target.value); setError(null); }} />
        <p id="upi-reference-help" className="text-xs text-[var(--muted)]">
          Find it in your UPI app: open the payment and look for “UTR” or “UPI reference”.
        </p>
      </div>
      <ErrorNote message={error} />
      <div className="space-y-2">
        <button type="submit" className={`${btnPrimary} w-full text-base`} disabled={busy}>
          {busy ? 'Sending…' : payment.renewal ? 'Renew my plan' : 'Turn on my plan'}
        </button>
        {byEmail && (
          <a href={email(digits)} className={`${btnSecondary} flex items-center justify-center`}>
            Email us the number
          </a>
        )}
        <button type="button" className={`${btnSecondary} w-full`} disabled={busy} onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  );
}

function Pay({ requestId, payment, onPaid }: { requestId: string; payment: Extract<PlanPayment, { state: 'pay' }>; onPaid: (p: PlanPayment) => void }) {
  const { renewal } = payment;
  const [period, setPeriod] = useState(payment.choices[0].period);
  const price = payment.choices.find((c) => c.period === period) ?? payment.choices[0];
  const [paid, setPaid] = useState(false);
  const email = (reference: string) =>
    `mailto:${SUPPORT}?subject=${encodeURIComponent(`${renewal ? 'Renewal of' : 'Payment for'} ${payment.plan}: ${payment.clinic}`)}&body=${encodeURIComponent(`UPI reference number: ${reference}`)}`;
  if (paid) return <SayPaid requestId={requestId} payment={payment} price={price} email={email} onPaid={onPaid} onBack={() => setPaid(false)} />;
  return (
    <>
      <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div>
          <h1 className="font-display text-lg font-semibold text-[var(--ink)]">{renewal ? 'Renew' : 'Pay for'} TheraNet {payment.plan}</h1>
          <p className="text-sm text-[var(--muted)]">
            {payment.clinic}
            {renewal && ` · paid until ${formatDateDMY(renewal.until)}`}
          </p>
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
        {renewal && renewal.creditPaise > 0 && (
          <p className="-mt-2 text-sm text-[var(--muted)]">
            {formatAmount(renewal.pricePaise)} less your credit of {formatAmount(renewal.creditPaise)}
          </p>
        )}
        {price.less && (
          <div className="-mt-2 space-y-1 text-sm text-[var(--muted)]">
            <p>
              {formatAmount(price.less.pricePaise)} less {formatAmount(price.less.creditPaise)} credit, the unused part of what you’ve already paid.
            </p>
            <p>{payment.plan} starts on the day you pay, for the full {price.period}.</p>
          </div>
        )}
        {/* A upi: link does nothing on a computer, so the button is for touch screens and the code leads elsewhere. */}
        <a href={price.upiUri} className={`${btnPrimary} hidden items-center justify-center text-base pointer-coarse:flex`}>
          Pay with a UPI app
        </a>
        <QrCode price={price} />
        <UpiId id={payment.upiId} name={payment.upiName} />
      </section>
      <section className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--ink)]">
        <h2 className="font-display text-base font-semibold">After you pay</h2>
        {payment.canSayPaid ? (
          <>
            <p>
              Come back here and tell us. {renewal ? `${payment.plan} is renewed` : `${payment.plan} turns on`} straight away. Already paid? There’s no need to pay again.
            </p>
            <button type="button" className={`${btnPrimary} w-full text-base`} onClick={() => { setPaid(true); window.scrollTo(0, 0); }}>
              I have paid
            </button>
          </>
        ) : (
          <>
            <p>
              Send us the 12-digit UPI reference number.{' '}
              {renewal ? `We check the payment and renew ${payment.plan}. If you have already paid, there’s no need to pay again.` : `We check the payment and switch ${payment.plan} on. Until then you stay on your present plan.`}
            </p>
            <a href={email('')} className={`${btnSecondary} inline-flex items-center`}>
              Email the reference number
            </a>
          </>
        )}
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
