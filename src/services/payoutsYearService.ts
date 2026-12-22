import type { FyMonth } from '@/domain/fiscalYear';
import type { Paise } from '@/domain/money';
import { settlementBalance } from '@/domain/partnerSettlement';
import type { UUID } from '@/domain/types';
import type { createDashboardService } from './dashboardService';
import type { createReportService } from './reportService';
import type { createSettlementService } from './settlementService';
import type { createTherapistPayService } from './therapistPayService';

export interface PartnerYearMonth extends FyMonth {
  /** What the month comes to between the clinic and the partner, always positive; `clinicPays` says the direction. */
  duePaise: Paise;
  clinicPays: boolean;
  receivedPaise: Paise;
  /** due − received: above 0 is still open, below 0 was paid beyond the figure. */
  openPaise: number;
}

export interface TherapistYearCell {
  earnedPaise: Paise;
  paidPaise: Paise;
  openPaise: number;
}

export interface TherapistYearPerson {
  therapistId: UUID;
  name: string;
  /** One entry per requested month, null where the therapist had no pay and no activity. */
  cells: (TherapistYearCell | null)[];
  earnedPaise: Paise;
  paidPaise: Paise;
}

type Deps = {
  reportService: ReturnType<typeof createReportService>;
  dashboardService: ReturnType<typeof createDashboardService>;
  settlementService: ReturnType<typeof createSettlementService>;
  therapistPayService: ReturnType<typeof createTherapistPayService>;
};

/**
 * Year-at-a-glance for Numbers › Payouts: one figure per month for the partner settlement, and one per therapist per
 * month for pay. Each month is worked out the same way its own screen does (same services), so a row here can never
 * disagree with the month sheet it opens.
 */
export function createPayoutsYearService(deps: Deps) {
  return {
    async partnerYear(clinicId: UUID, months: FyMonth[], partnerCollects: boolean): Promise<PartnerYearMonth[]> {
      return Promise.all(
        months.map(async (m) => {
          const [report, collection, received] = await Promise.all([
            deps.reportService.monthly(clinicId, m),
            deps.dashboardService.monthlyCollection(clinicId, m),
            deps.settlementService.totalReceived(clinicId, m.year, m.month),
          ]);
          const b = settlementBalance({
            partnerCollects,
            totalPartnerSharePaise: report.total.partnerSharePaise,
            totalPostTaxPaise: report.total.postTaxPaise,
            visits: collection.settlementVisits,
          });
          return { ...m, duePaise: b.duePaise, clinicPays: b.clinicPays, receivedPaise: received, openPaise: b.duePaise - received };
        })
      );
    },

    /** Which of the months have their therapist pay locked (a month that cannot be read counts as open). */
    async lockedMonths(clinicId: UUID, months: FyMonth[]): Promise<boolean[]> {
      return Promise.all(
        months.map(async (m) => {
          try {
            return (await deps.therapistPayService.monthStatus(clinicId, m.year, m.month))?.status === 'locked';
          } catch {
            return false;
          }
        })
      );
    },

    async therapistYear(clinicId: UUID, months: FyMonth[]): Promise<TherapistYearPerson[]> {
      const perMonth = await Promise.all(months.map((m) => deps.therapistPayService.earnings(clinicId, m.year, m.month)));
      const people = new Map<UUID, TherapistYearPerson>();
      perMonth.forEach((rows, i) => {
        for (const r of rows) {
          if (r.totalPaise === 0 && r.paidPaise === 0) continue;
          let p = people.get(r.therapistId);
          if (!p) {
            p = { therapistId: r.therapistId, name: r.name, cells: months.map(() => null), earnedPaise: 0 as Paise, paidPaise: 0 as Paise };
            people.set(r.therapistId, p);
          }
          p.cells[i] = { earnedPaise: r.totalPaise, paidPaise: r.paidPaise, openPaise: r.totalPaise - r.paidPaise };
          p.earnedPaise = (p.earnedPaise + r.totalPaise) as Paise;
          p.paidPaise = (p.paidPaise + r.paidPaise) as Paise;
        }
      });
      return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}
