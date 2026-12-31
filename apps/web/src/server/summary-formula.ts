import { z } from "zod";

export const pageSchema = z.enum(["journal", "trades", "missed"]);
export type SummaryPage = z.infer<typeof pageSchema>;
export type MetricRow = Record<string, number | string | null | undefined> & { day: string };
const aggregate = z.enum(["count", "sum", "average", "min", "max"]);
const field = z.string().min(1).max(64);
const term = z.strictObject({
  field,
  aggregate,
  daily: aggregate
    .optional()
    .describe(
      "First aggregate within each local day, then reduce the daily results with this operation.",
    ),
  minPerDay: z.number().int().positive().optional(),
  where: z
    .array(
      z.strictObject({
        field,
        comparison: z.enum(["eq", "ne", "gte", "lte", "gt", "lt"]),
        value: z.union([z.number(), z.string().max(120)]),
      }),
    )
    .max(8)
    .optional(),
});
export const definitionSchema = z.strictObject({
  title: z.string().trim().min(1).max(80),
  symbol: z
    .string()
    .trim()
    .min(1)
    .max(8)
    .optional()
    .describe("Display prefix, e.g. $ or €. No conversion."),
  color: z
    .string()
    .regex(/^(pnl|#[0-9a-fA-F]{6})$/)
    .optional()
    .describe("Use pnl for signed green/red values or a fixed #RRGGBB color."),
  decimalSeparator: z
    .enum([".", ","])
    .optional()
    .describe("Decimal mark. Omit for browser locale."),
  unit: z
    .enum(["number", "R", "percent"])
    .describe("Percent displays a fraction multiplied by 100."),
  terms: z
    .array(
      z.union([
        term,
        z.strictObject({
          stat: field.describe("A named whole-selection statistic from list_summary_blocks."),
        }),
      ]),
    )
    .min(1)
    .max(8),
  operators: z
    .array(z.enum(["add", "subtract", "multiply", "divide"]))
    .max(7)
    .optional()
    .describe("Combine terms from left to right."),
});
export type Definition = z.infer<typeof definitionSchema>;
const tradeFields = [
  "one",
  "realizedR",
  "plannedR",
  "netPnl",
  "grossPnl",
  "fees",
  "quantity",
  "rating",
  "minutesHeld",
  "wins",
  "executionCount",
  "avgEntry",
  "avgExit",
  "totalPossibleR",
];
const tradeLabels = ["day", "symbol", "status", "direction", "strategy", "accountId"];
export const catalog = {
  trades: {
    numbers: tradeFields,
    labels: tradeLabels,
    stats: ["netPnl", "profitFactor", "winRate", "avgWinLossRatio", "closedTrades"],
  },
  journal: {
    numbers: [...tradeFields, "routineCompletion", "accordingToDailyBias"],
    labels: tradeLabels,
    stats: [
      "consecutiveWinningDays",
      "consecutiveLosingDays",
      "accordingToDailyBias",
      "routineCompletion",
      "netPnl",
      "trades",
      "winRate",
    ],
  },
  missed: {
    numbers: ["one", "rulesAssessed", "rulesFollowed", "rulesFollowedRate"],
    labels: ["day", "symbol", "strategy", "outcome"],
    stats: ["missedTrades", "backToEntryRate", "extendedTo2RRate", "rulesFollowedRate"],
  },
};
export const titles = {
  trades: ["Net cumulative P&L", "Profit factor", "Trade win %", "Avg win / loss"],
  journal: [
    "Consecutive winning days",
    "Consecutive losing days",
    "According to Daily Bias",
    "Routine completion",
  ],
  missed: ["Number of missed trades", "Back to entry %", "Extended to 2R %", "Rules followed %"],
};
function reduce(values: number[], op: z.infer<typeof aggregate>): number | null {
  if (op === "count") return values.length;
  if (!values.length) return null;
  if (op === "min" || op === "max")
    return values.reduce((a, b) => (op === "min" ? Math.min(a, b) : Math.max(a, b)));
  const sum = values.reduce((a, b) => a + b, 0);
  return op === "average" ? sum / values.length : sum;
}
export type PeriodStats = Record<string, number | null>;
export function calculate(
  page: SummaryPage,
  definition: Definition,
  rows: MetricRow[],
  stats: PeriodStats = {},
) {
  const { numbers, labels } = catalog[page];
  if ((definition.operators?.length ?? 0) !== definition.terms.length - 1)
    throw Error("Provide one operator between each pair of terms.");
  const values = definition.terms.map((term) => {
    if ("stat" in term) {
      if (!catalog[page].stats.includes(term.stat))
        throw Error(
          `Statistic ${term.stat} is unavailable for ${page}. Use list_summary_blocks for supported statistics.`,
        );
      return stats[term.stat] ?? null;
    }
    if (!numbers.includes(term.field))
      throw Error(
        `Field ${term.field} is unavailable for ${page}. Use list_summary_blocks for supported fields.`,
      );
    if (term.minPerDay && !term.daily) throw Error("minPerDay requires daily aggregation.");
    for (const f of term.where ?? []) {
      if (
        !(numbers.includes(f.field) && typeof f.value === "number") &&
        !(
          labels.includes(f.field) &&
          typeof f.value === "string" &&
          ["eq", "ne"].includes(f.comparison)
        )
      )
        throw Error(`Unsupported filter on ${f.field} for ${page}.`);
    }
    const groups = new Map<string, number[]>();
    for (const row of rows) {
      if (
        !(term.where ?? []).every((f) => {
          const v = row[f.field];
          if (v == null) return false;
          switch (f.comparison) {
            case "eq":
              return v === f.value;
            case "ne":
              return v !== f.value;
            case "gte":
              return v >= f.value;
            case "lte":
              return v <= f.value;
            case "gt":
              return v > f.value;
            case "lt":
              return v < f.value;
          }
        })
      )
        continue;
      const n = row[term.field];
      if (typeof n !== "number" || !Number.isFinite(n)) continue;
      const key = term.daily ? row.day : "";
      const group = groups.get(key);
      if (group) group.push(n);
      else groups.set(key, [n]);
    }
    if (!term.daily) return reduce(groups.get("") ?? [], term.aggregate);
    return reduce(
      [...groups.values()]
        .filter((g) => g.length >= (term.minPerDay ?? 1))
        .map((g) => reduce(g, term.aggregate)!),
      term.daily,
    );
  });
  const result = values.reduce<number | null>((a, b, i) => {
    if (i === 0) return b;
    if (a === null || b === null) return null;
    switch (definition.operators![i - 1]) {
      case "add":
        return a + b;
      case "subtract":
        return a - b;
      case "multiply":
        return a * b;
      default:
        return b === 0 ? null : a / b;
    }
  }, null);
  return result !== null && Number.isFinite(result) ? result : null;
}
