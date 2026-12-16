import type { BalanceEntityType, BalanceEvent, PeriodKind, PeriodRollup } from "./types";
import { currentMonth, toMonth } from "./months";

export function nowIso(date = new Date()) {
  return date.toISOString();
}

export function currentDay(date = new Date()) {
  return `${toMonth(date.getFullYear(), date.getMonth() + 1)}-${String(date.getDate()).padStart(2, "0")}`;
}

export type HistoryWrite = {
  entityType: BalanceEntityType;
  entityId: string;
  field: string;
  amount: number;
  previousAmount?: number | null;
  source?: string;
  at?: Date;
};

/** Build event + day/month rollup payloads for a balance-like field change. */
export function historyPayloads(input: HistoryWrite): {
  event: Omit<BalanceEvent, "id">;
  rollups: Omit<PeriodRollup, "updatedAt">[];
  changed: boolean;
} {
  const at = input.at ?? new Date();
  const recordedAt = nowIso(at);
  const changed =
    input.previousAmount === undefined ||
    input.previousAmount === null ||
    Math.abs(input.previousAmount - input.amount) > 0.00001;

  return {
    changed,
    event: {
      entityType: input.entityType,
      entityId: input.entityId,
      field: input.field,
      amount: input.amount,
      previousAmount: input.previousAmount ?? null,
      recordedAt,
      source: input.source ?? "manual",
    },
    rollups: [
      {
        period: currentDay(at),
        periodKind: "day" as PeriodKind,
        entityType: input.entityType,
        entityId: input.entityId,
        metric: input.field,
        amount: input.amount,
      },
      {
        period: currentMonth(at),
        periodKind: "month" as PeriodKind,
        entityType: input.entityType,
        entityId: input.entityId,
        metric: input.field,
        amount: input.amount,
      },
      {
        period: String(at.getFullYear()),
        periodKind: "year" as PeriodKind,
        entityType: input.entityType,
        entityId: input.entityId,
        metric: input.field,
        amount: input.amount,
      },
    ],
  };
}
