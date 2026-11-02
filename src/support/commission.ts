import { round2 } from './utils';

export type FeeUnit = 'PERCENTAGE' | 'DOLLAR';

export interface CommissionSettings {
  creditFee: number;
  creditFeeUnit: FeeUnit;
  checkFee: number;
  checkFeeUnit: FeeUnit;
  cashFee: number;
  cashFeeUnit: FeeUnit;
  additionalFee: number;
  additionalFeeUnit: FeeUnit;
  technicalBaseRate: number;
  technicalBaseRateUnit: FeeUnit;
  deductFromTotal: boolean;
}

export interface JobFinancials {
  total: number;
  parts: number;
  payments: { method: 'credit' | 'check' | 'cash'; amount: number }[];
}

/**
 * Independent re-implementation of the technician commission / company profit calculation,
 * driven by the user's commission settings (Settings → Timesheets / commissions).
 *
 * NOTE: The formula below follows the fields exposed by CreateCommissionSettingsInput.
 * Confirm it against the product's expected screenshots before relying on @commission scenarios.
 */
export class CommissionCalculator {
  private fee(amount: number, value: number, unit: FeeUnit) {
    return unit === 'PERCENTAGE' ? (amount * value) / 100 : value;
  }

  calculate(job: JobFinancials, s: CommissionSettings) {
    const feeFor = { credit: [s.creditFee, s.creditFeeUnit], check: [s.checkFee, s.checkFeeUnit], cash: [s.cashFee, s.cashFeeUnit] } as const;
    const paymentFees = job.payments.reduce((acc, p) => acc + this.fee(p.amount, feeFor[p.method][0], feeFor[p.method][1]), 0);
    const additional = this.fee(job.total, s.additionalFee, s.additionalFeeUnit);
    const base = s.deductFromTotal ? job.total - job.parts - paymentFees - additional : job.total - job.parts;
    const techCommission = this.fee(base, s.technicalBaseRate, s.technicalBaseRateUnit);
    const companyProfit = job.total - job.parts - paymentFees - additional - techCommission;
    return { paymentFees: round2(paymentFees), additional: round2(additional), base: round2(base), techCommission: round2(techCommission), companyProfit: round2(companyProfit) };
  }

  /** Recalculates every row of a commissions report and returns rows that disagree (±0.01). */
  async verifyReport(report: any, settingsFor: (userId: string) => Promise<any>) {
    const rows: any[] = report?.rows ?? report?.items ?? report?.commissions ?? report?.data ?? [];
    const mismatches: { row: unknown; expected: unknown }[] = [];
    for (const row of rows) {
      const settings = (await settingsFor(row.userId ?? row.techId))?.commissionSettings ?? (await settingsFor(row.userId ?? row.techId));
      if (!settings || row.total === undefined) continue;
      const expected = this.calculate({ total: row.total, parts: row.parts ?? row.partsCost ?? 0, payments: row.payments ?? [] }, settings);
      const actualCommission = row.techCommission ?? row.commission ?? row.technicianCommission;
      if (actualCommission !== undefined && Math.abs(actualCommission - expected.techCommission) > 0.01) mismatches.push({ row, expected });
    }
    return mismatches;
  }
}
