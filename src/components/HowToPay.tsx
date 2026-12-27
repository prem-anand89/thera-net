import { Link } from '@tanstack/react-router';
import type { UUID } from '@/domain/types';
import { pillSmAccent } from './ui';

/** Opens the payment page of a plan request. */
export function HowToPay({ requestId }: { requestId: UUID }) {
  return (
    <Link to="/pay/$requestId" params={{ requestId }} className={`${pillSmAccent} shrink-0`}>
      How to pay
    </Link>
  );
}
