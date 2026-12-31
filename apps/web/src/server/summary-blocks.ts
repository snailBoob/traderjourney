import { dayKeyOf, plannedR, tradeR, type AnnotatedTrade } from "@traderjourney/core";
import {
  calculate,
  definitionSchema,
  titles,
  type Definition,
  type MetricRow,
  type PeriodStats,
  type SummaryPage,
} from "./summary-formula";
import { getSetting, setSetting } from "./settings";

const key = (page: SummaryPage, slot: number) => `summaryBlock:${page}:${slot}`;
export function blockDefinitions(page: SummaryPage) {
  return titles[page].map((title, i) => {
    const raw = getSetting(key(page, i + 1));
    const definition = raw ? definitionSchema.parse(JSON.parse(raw)) : null;
    return { slot: i + 1, title: definition?.title ?? title, definition };
  });
}
export function saveBlock(page: SummaryPage, slot: number, definition: Definition) {
  setSetting(key(page, slot), JSON.stringify(definition));
}
export function blockValue(
  page: SummaryPage,
  definition: Definition,
  rows: MetricRow[],
  stats: PeriodStats,
) {
  const sensitive = definition.terms.some((t) =>
    ("stat" in t ? [t.stat] : [t.field, ...(t.where ?? []).map((f) => f.field)]).some((f) =>
      ["netPnl", "grossPnl", "fees", "avgEntry", "avgExit"].includes(f),
    ),
  );
  const [term] = definition.terms;
  const journalNetTotal =
    page === "journal" &&
    definition.title === "Total Net P&L" &&
    definition.unit === "number" &&
    definition.terms.length === 1 &&
    term &&
    "field" in term &&
    term.field === "netPnl" &&
    term.aggregate === "sum" &&
    !term.daily;
  return {
    title: definition.title,
    unit: definition.unit,
    symbol: definition.symbol ?? (journalNetTotal ? "$" : undefined),
    color: definition.color ?? (journalNetTotal ? "pnl" : undefined),
    decimalSeparator: definition.decimalSeparator ?? (journalNetTotal ? "." : undefined),
    value: calculate(page, definition, rows, stats),
    sensitive,
  };
}
export function renderBlocks(
  page: SummaryPage,
  source: () => MetricRow[],
  stats: PeriodStats,
  preview?: Definition,
) {
  if (preview) return [blockValue(page, preview, source(), stats)];
  let rows: MetricRow[] | undefined;
  return blockDefinitions(page).map(({ definition }) =>
    definition ? blockValue(page, definition, (rows ??= source()), stats) : null,
  );
}
export function tradeMetricRow(t: AnnotatedTrade, timeZone: string): MetricRow {
  return {
    day: dayKeyOf(t.closedAt ?? t.openedAt, timeZone),
    one: 1,
    symbol: t.symbol,
    status: t.status,
    direction: t.direction,
    strategy: t.annotations?.playbook,
    accountId: t.accountId,
    wins: t.closedAt ? Number(t.status === "win") : null,
    realizedR: tradeR(t),
    plannedR: plannedR(t),
    netPnl: t.netPnl,
    grossPnl: t.grossPnl,
    fees: t.fees,
    quantity: t.quantity,
    avgEntry: t.avgEntry,
    avgExit: t.avgExit,
    executionCount: t.executionCount,
    minutesHeld: t.durationMs == null ? null : t.durationMs / 60000,
    rating: t.annotations?.rating,
    totalPossibleR: t.annotations?.totalPossibleR,
  };
}
