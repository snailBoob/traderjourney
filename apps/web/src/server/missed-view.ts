import { desc, eq } from "drizzle-orm";
import { db, missedTrades, missedTradeRuleChecks, playbooks, snapshots } from "@/db";
import { ok } from "./api";
import { outcomeTags } from "./outcome-tags";
import { renderBlocks } from "./summary-blocks";
import { missedSummary } from "@/lib/missed-summary";
import type { Definition } from "./summary-formula";
export function missedView(request: Request, preview?: Definition) {
  const search = new URL(request.url).searchParams;
  const list = (value: string | null) =>
    (value ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  const from = search.get("from");
  const to = search.get("to");
  const playbookId = search.get("playbookId");
  const symbols = list(search.get("symbol")?.toUpperCase() ?? null);
  const excludedSymbols = list(search.get("excludeSymbol")?.toUpperCase() ?? null);
  const requiredTags = list(search.get("tag"));
  const outcome = search.get("status");
  const ruleFilter = search.get("missedRuleFollowed");
  const trades = db
    .select()
    .from(missedTrades)
    .orderBy(desc(missedTrades.observedAt), desc(missedTrades.createdAt))
    .all()
    .filter((trade) => {
      const day = trade.observedAt.slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (playbookId && trade.playbookId !== playbookId) return false;
      if (symbols.length && !symbols.includes(trade.symbol.toUpperCase())) return false;
      if (excludedSymbols.includes(trade.symbol.toUpperCase())) return false;
      if (outcome && trade.outcome !== outcome) return false;
      if (requiredTags.length) {
        let tags: string[] = [];
        try {
          const parsed = JSON.parse(trade.tagsJson ?? "[]") as unknown;
          tags = Array.isArray(parsed)
            ? parsed.filter((tag): tag is string => typeof tag === "string")
            : [];
        } catch {
          tags = [];
        }
        if (
          !requiredTags.every((tag) =>
            tags.some((existing) => existing.toLocaleLowerCase() === tag.toLocaleLowerCase()),
          )
        )
          return false;
      }
      return true;
    });
  const checks = db.select().from(missedTradeRuleChecks).all();
  const playbookMap = new Map(
    db
      .select()
      .from(playbooks)
      .all()
      .map((book) => [book.id, [...new Set(JSON.parse(book.rulesJson) as string[])]]),
  );
  const checkMap = new Map<string, Map<string, boolean>>();
  for (const check of checks) {
    const list = checkMap.get(check.missedTradeId) ?? new Map<string, boolean>();
    list.set(check.rule, check.followed);
    checkMap.set(check.missedTradeId, list);
  }
  const storedSnapshots = db
    .select({ ownerId: snapshots.ownerId, id: snapshots.id })
    .from(snapshots)
    .where(eq(snapshots.ownerType, "missed"))
    .all();
  const snapshotByOwner = new Map(storedSnapshots.map(({ ownerId, id }) => [ownerId, id]));
  const labels = new Map(outcomeTags().map((tag) => [tag.id, tag.label]));
  const mappedTrades = trades.map((trade) => {
    const rules = trade.playbookId ? (playbookMap.get(trade.playbookId) ?? []) : [];
    const storedChecks = checkMap.get(trade.id) ?? new Map<string, boolean>();
    const ruleChecks = rules.map((rule) => ({ rule, followed: storedChecks.get(rule) ?? null }));
    const assessed = ruleChecks.filter((check) => check.followed !== null);
    const followed = assessed.filter((check) => check.followed === true).length;
    return {
      ...trade,
      outcomeTag: trade.outcome ? (labels.get(trade.outcome) ?? trade.outcome) : null,
      tags: (() => {
        try {
          const parsed = JSON.parse(trade.tagsJson ?? "[]") as unknown;
          return Array.isArray(parsed)
            ? parsed.filter((tag): tag is string => typeof tag === "string")
            : [];
        } catch {
          return [];
        }
      })(),
      snapshotAttachmentId: snapshotByOwner.has(trade.id) ? trade.id : null,
      snapshotId: snapshotByOwner.get(trade.id) ?? null,
      ruleReview: { followed, assessed: assessed.length, total: rules.length },
      ruleChecks,
    };
  });
  const filteredTrades =
    ruleFilter && ruleFilter !== "all"
      ? mappedTrades.filter((trade) => {
          if (ruleFilter === "not_assessed") return trade.ruleReview.assessed === 0;
          if (ruleFilter === "all_followed")
            return (
              trade.ruleReview.total > 0 &&
              trade.ruleReview.assessed === trade.ruleReview.total &&
              trade.ruleReview.followed === trade.ruleReview.total
            );
          if (ruleFilter === "some_broken")
            return (
              trade.ruleReview.assessed > 0 && trade.ruleReview.followed < trade.ruleReview.assessed
            );
          if (ruleFilter === "none_followed")
            return trade.ruleReview.assessed > 0 && trade.ruleReview.followed === 0;
          return true;
        })
      : mappedTrades;
  // "Entries limit": the list is newest-first, so keep only the most recent entries;
  // the client computes its totals from this truncated list.
  const entriesParam = Number.parseInt(search.get("entries") ?? "", 10);
  const entries = Number.isInteger(entriesParam) && entriesParam > 0 ? entriesParam : null;
  const selected = entries ? filteredTrades.slice(0, entries) : filteredTrades;
  const totals = missedSummary(selected);
  const blocks = renderBlocks(
    "missed",
    () =>
      selected.map((t) => ({
        one: 1,
        day: t.observedAt.slice(0, 10),
        symbol: t.symbol,
        strategy: t.playbookId,
        outcome: t.outcomeTag,
        rulesAssessed: t.ruleReview.assessed,
        rulesFollowed: t.ruleReview.followed,
        rulesFollowedRate: t.ruleReview.assessed
          ? t.ruleReview.followed / t.ruleReview.assessed
          : null,
      })),
    {
      missedTrades: totals.total,
      backToEntryRate: totals.backPercent / 100,
      extendedTo2RRate: totals.extendedPercent / 100,
      rulesFollowedRate:
        totals.rulesFollowedPercent === null ? null : totals.rulesFollowedPercent / 100,
    },
    preview,
  );
  return ok(preview ? { blocks } : { trades: selected, blocks });
}
