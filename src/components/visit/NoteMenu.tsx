import { Link } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { KebabMenu, menuItem } from '@/components/ui';

/**
 * "+ Note ▾" for a first visit: one button that opens Assessment or Quick note. Used wherever a row offers both, on every
 * screen size, so a row stays one line of buttons (owner, 2026-12-31).
 */
export function NoteMenu({
  patientId,
  search,
  className,
  title,
}: {
  patientId: string;
  search: { visitId?: string; appointmentId?: string; from?: PatientProfileBackTarget };
  /** The pill's look (`pillSm*`). */
  className: string;
  title?: string;
}) {
  return (
    <KebabMenu
      trigger={{
        label: (
          <>
            + Note{' '}
            <span aria-hidden="true" className="text-[10px] max-[21rem]:hidden">
              ▾
            </span>
          </>
        ),
        className,
        title,
      }}
    >
      {(close) => (
        <>
          <Link to="/patients/$patientId/notes/new" params={{ patientId }} search={search} className={menuItem} onClick={close}>
            Assessment
          </Link>
          <Link
            to="/patients/$patientId/notes/new-session"
            params={{ patientId }}
            search={search}
            className={menuItem}
            title="Short note for now; the assessment can be done later"
            onClick={close}
          >
            Quick note
          </Link>
        </>
      )}
    </KebabMenu>
  );
}
