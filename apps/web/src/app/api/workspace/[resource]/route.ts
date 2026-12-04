import { missedView } from "@/server/missed-view";
import { outcomeTags, resolveOutcome } from "@/server/outcome-tags";
import { and, asc, eq } from "drizzle-orm";
import { dayKeyOf } from "@traderjourney/core";
import {
  db,
  noteTemplates,
  progressRules,
  progressChecks,
  missedTrades,
  attachments,
  snapshots,
  playbooks,
  accounts,
  missedTradeRuleChecks,
} from "@/db";
import { handler, ok, bad, requireValue, RequestError } from "@/server/api";
import { newId, nowIso } from "@/server/ids";
import { getJournalDefaults, getTimeZone, setSetting } from "@/server/settings";
import { scheduledRules } from "@/lib/progress";
import { parseJournalDefaults } from "@/lib/journal-defaults";
import { fetchTradingViewSnapshot, validTradingViewUrl } from "@/lib/tradingview-snapshot";
import {
  createNoteTemplate,
  listNoteTemplates,
  validTemplateScopes,
} from "@/server/note-templates";

type Context = { params: Promise<{ resource: string }> };
const today = () => dayKeyOf(nowIso(), getTimeZone());
const rules = () =>
  db
    .select()
    .from(progressRules)
    .orderBy(asc(progressRules.stage), asc(progressRules.sortOrder), asc(progressRules.createdAt))
    .all()
    .map((r) => ({ ...r, weekdays: JSON.parse(r.weekdaysJson) as number[] }));
const validDate = (s: unknown): s is string =>
  typeof s === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !isNaN(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
const text = (s: unknown, max = 100000): s is string => typeof s === "string" && s.length <= max;

export const GET = handler(async (_request: Request, { params }: Context) => {
  const { resource } = await params;
  if (resource === "outcomes") return ok({ outcomes: outcomeTags() });
  if (resource === "templates") {
    const scope = new URL(_request.url).searchParams.get("scope");
    return ok({ templates: listNoteTemplates(scope) });
  }
  if (resource === "progress")
    return ok({ rules: rules(), checks: db.select().from(progressChecks).all(), today: today() });
  if (resource === "missed") return missedView(_request);
  if (resource === "defaults") return ok(getJournalDefaults());
  return bad("Unknown resource", 404);
});

export const POST = handler(async (request: Request, { params }: Context) => {
  const { resource } = await params;
  const b = await request.json();
  if (resource === "templates") {
    requireValue(
      text(b.name, 100) && b.name.trim() && text(b.content),
      "A template needs a name and content (up to 100,000 characters).",
    );
    const scopes = b.scopes ?? ["all"];
    requireValue(validTemplateScopes(scopes), "Choose at least one valid template location.");
    return ok({ id: createNoteTemplate(b.name, b.content, scopes) });
  }
  if (resource === "progress") {
    if (Array.isArray(b.reorder)) {
      for (const item of b.reorder) {
        requireValue(
          text(item?.id, 200) && Number.isInteger(item?.sortOrder),
          "Invalid routine order.",
        );
        db.update(progressRules)
          .set({ sortOrder: item.sortOrder })
          .where(eq(progressRules.id, item.id))
          .run();
      }
      return ok({ saved: true });
    }
    if (b.ruleId) {
      requireValue(
        validDate(b.date) && b.date <= today() && typeof b.done === "boolean",
        "Choose a valid date up to today.",
      );
      requireValue(
        scheduledRules(rules(), b.date).some((r) => r.id === b.ruleId),
        "This routine is not scheduled on that date.",
      );
      const id = `${b.ruleId}:${b.date}`;
      db.insert(progressChecks)
        .values({ id, ruleId: b.ruleId, date: b.date, done: b.done })
        .onConflictDoUpdate({ target: progressChecks.id, set: { done: b.done } })
        .run();
      return ok({ saved: true });
    }
    requireValue(
      text(b.title, 200) &&
        b.title.trim() &&
        ["Before trading", "During trading", "After trading"].includes(b.stage),
      "Enter a routine title and stage.",
    );
    requireValue(
      Array.isArray(b.weekdays) &&
        b.weekdays.length > 0 &&
        b.weekdays.every((n: unknown) => Number.isInteger(n) && Number(n) >= 0 && Number(n) <= 6),
      "Select at least one weekday.",
    );
    const id = newId();
    db.insert(progressRules)
      .values({
        id,
        title: b.title.trim(),
        stage: b.stage,
        weekdaysJson: JSON.stringify([...new Set(b.weekdays)]),
        createdAt: today(),
        sortOrder: (() => {
          const rows = db
            .select({ sortOrder: progressRules.sortOrder })
            .from(progressRules)
            .where(eq(progressRules.stage, b.stage))
            .all();
          return rows.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
        })(),
      })
      .run();
    return ok({ id });
  }
  if (resource === "missed") {
    requireValue(text(b.symbol, 80) && b.symbol.trim(), "Enter a symbol.");
    requireValue(
      text(b.observedAt, 40) && /^\d{4}-\d{2}-\d{2}$/.test(b.observedAt) && validDate(b.observedAt),
      "Enter a valid observation date.",
    );
    requireValue(
      b.outcome === undefined ||
        b.outcome === null ||
        b.outcome === "" ||
        (typeof b.outcome === "string" && outcomeTags().some((tag) => tag.id === b.outcome)),
      "Choose a valid outcome.",
    );
    requireValue(
      b.outcomeTag == null || text(b.outcomeTag, 120),
      "Enter one outcome of at most 120 characters.",
    );
    requireValue(text(b.notes ?? ""), "Notes are too long.");
    requireValue(
      !b.tradingViewUrl || validTradingViewUrl(b.tradingViewUrl),
      "Enter a TradingView snapshot URL.",
    );
    requireValue(
      !b.playbookId || db.select().from(playbooks).where(eq(playbooks.id, b.playbookId)).get(),
      "Strategy not found.",
    );
    const existing = b.id
      ? db.select().from(missedTrades).where(eq(missedTrades.id, b.id)).get()
      : undefined;
    if (b.id) requireValue(existing, "Missed trade not found.");
    const id = b.id ?? newId();
    const tradingViewUrl = b.tradingViewUrl?.trim() || null;
    const existingSnapshot = db
      .select({ id: snapshots.id })
      .from(snapshots)
      .where(and(eq(snapshots.ownerType, "missed"), eq(snapshots.ownerId, id)))
      .all();
    const shouldFetchSnapshot =
      Boolean(tradingViewUrl) &&
      (tradingViewUrl !== existing?.tradingViewUrl || existingSnapshot.length === 0);
    let snapshot: { bytes: Buffer; mime: string } | null = null;
    if (shouldFetchSnapshot && tradingViewUrl)
      snapshot = await fetchTradingViewSnapshot(tradingViewUrl);

    const selectedBook = b.playbookId
      ? db.select().from(playbooks).where(eq(playbooks.id, b.playbookId)).get()
      : null;
    const strategyRules = selectedBook
      ? [...new Set(JSON.parse(selectedBook.rulesJson) as string[])]
      : [];
    const submittedChecks = Array.isArray(b.ruleChecks) ? b.ruleChecks : [];
    requireValue(
      submittedChecks.every(
        (check: any) =>
          check &&
          strategyRules.includes(check.rule) &&
          (check.followed === null || typeof check.followed === "boolean"),
      ),
      "Choose valid Strategy Rule Review values.",
    );
    const tags = Array.isArray(b.tags)
      ? [
          ...new Set(
            b.tags
              .filter((tag: unknown): tag is string => typeof tag === "string")
              .map((tag: string) => tag.trim())
              .filter(Boolean),
          ),
        ].slice(0, 50)
      : [];
    const values = {
      symbol: b.symbol.trim().toUpperCase(),
      observedAt: b.observedAt,
      playbookId: b.playbookId || null,
      outcome: b.outcome || null,
      tagsJson: JSON.stringify(tags),
      tradingViewUrl,
      notes: b.notes ?? "",
    };
    db.transaction(() => {
      if (b.outcomeTag !== undefined) values.outcome = resolveOutcome(b.outcomeTag ?? "");
      if (existing) db.update(missedTrades).set(values).where(eq(missedTrades.id, id)).run();
      else
        db.insert(missedTrades)
          .values({ id, ...values, createdAt: nowIso() })
          .run();
      if (!tradingViewUrl || shouldFetchSnapshot) {
        for (const snapshot of existingSnapshot)
          db.delete(snapshots).where(eq(snapshots.id, snapshot.id)).run();
      }
      db.delete(missedTradeRuleChecks).where(eq(missedTradeRuleChecks.missedTradeId, id)).run();
      for (const check of submittedChecks) {
        if (check.followed === null) continue;
        db.insert(missedTradeRuleChecks)
          .values({
            id: JSON.stringify([id, selectedBook!.id, check.rule]),
            missedTradeId: id,
            playbookId: selectedBook!.id,
            rule: check.rule,
            followed: check.followed,
          })
          .run();
      }
      if (snapshot) {
        db.insert(snapshots)
          .values({
            id: newId(),
            ownerType: "missed",
            ownerId: id,
            mime: snapshot.mime,
            size: snapshot.bytes.length,
            data: snapshot.bytes,
            createdAt: nowIso(),
          })
          .run();
      }
    });
    return ok({ id });
  }
  if (resource === "defaults") {
    const known = new Set(
      db
        .select({ id: accounts.id })
        .from(accounts)
        .all()
        .map((a) => a.id),
    );
    const parsed = parseJournalDefaults(b, (id) => known.has(id));
    if (parsed.error !== undefined) return bad(parsed.error);
    setSetting("journalDefaults", JSON.stringify(parsed.defaults));
    return ok({ saved: true });
  }
  return bad("Unknown resource", 404);
});

export const PATCH = handler(async (request: Request, { params }: Context) => {
  const { resource } = await params;
  const b = await request.json();
  if (resource === "templates") {
    requireValue(text(b.id, 200), "Invalid id.");
    const existing = db.select().from(noteTemplates).where(eq(noteTemplates.id, b.id)).get();
    requireValue(existing, "Template not found.");
    const patch: { name?: string; content?: string; scopesJson?: string } = {};
    if (b.name !== undefined) {
      requireValue(text(b.name, 100) && b.name.trim(), "A template needs a name.");
      patch.name = b.name.trim();
    }
    if (b.content !== undefined) {
      requireValue(text(b.content), "Template content is too long.");
      patch.content = b.content;
    }
    if (b.scopes !== undefined) {
      requireValue(validTemplateScopes(b.scopes), "Choose at least one valid template location.");
      patch.scopesJson = JSON.stringify(b.scopes);
    }
    requireValue(Object.keys(patch).length > 0, "Nothing to update.");
    db.update(noteTemplates).set(patch).where(eq(noteTemplates.id, b.id)).run();
    return ok({ saved: true });
  }
  if (resource === "progress") {
    requireValue(text(b.id, 200), "Invalid id.");
    requireValue(text(b.title, 200) && b.title.trim(), "Enter a routine title.");
    db.update(progressRules).set({ title: b.title.trim() }).where(eq(progressRules.id, b.id)).run();
    return ok({ saved: true });
  }
  return bad("Unknown resource", 404);
});

export const DELETE = handler(async (request: Request, { params }: Context) => {
  const { resource } = await params;
  const b = await request.json();
  if (resource === "missed" && b.all === true) {
    db.transaction(() => {
      db.delete(attachments).where(eq(attachments.ownerType, "missed")).run();
      db.delete(snapshots).where(eq(snapshots.ownerType, "missed")).run();
      db.delete(missedTradeRuleChecks).run();
      db.delete(missedTrades).run();
    });
    return ok({ saved: true });
  }
  requireValue(text(b.id, 200), "Invalid id.");
  if (resource === "templates") db.delete(noteTemplates).where(eq(noteTemplates.id, b.id)).run();
  else if (resource === "progress") {
    db.delete(progressChecks).where(eq(progressChecks.ruleId, b.id)).run();
    db.delete(progressRules).where(eq(progressRules.id, b.id)).run();
  } else if (resource === "missed") {
    requireValue(
      db.select().from(missedTrades).where(eq(missedTrades.id, b.id)).get(),
      "Missed trade not found.",
    );
    requireValue(b.delete === true, "Unsupported missed trade action.");
    db.delete(attachments)
      .where(and(eq(attachments.ownerType, "missed"), eq(attachments.ownerId, b.id)))
      .run();
    db.delete(snapshots)
      .where(and(eq(snapshots.ownerType, "missed"), eq(snapshots.ownerId, b.id)))
      .run();
    db.delete(missedTradeRuleChecks).where(eq(missedTradeRuleChecks.missedTradeId, b.id)).run();
    db.delete(missedTrades).where(eq(missedTrades.id, b.id)).run();
  } else return bad("Unknown resource", 404);
  return ok({ saved: true });
});
