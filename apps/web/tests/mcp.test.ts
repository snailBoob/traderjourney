import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const dir = mkdtempSync(join(tmpdir(), "journal-mcp-"));
const token = "a".repeat(64);
const url = "http://localhost:3000/api/mcp";
const managerUrl = "http://localhost:3000/api/settings/mcp";
const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: session }) }));
let data: typeof import("../src/db");
let route: typeof import("../src/app/api/mcp/route");
let management: typeof import("../src/app/api/settings/mcp/route");
let auth: typeof import("../src/server/auth");
let middleware: (typeof import("../src/middleware"))["middleware"];

beforeAll(async () => {
  vi.stubEnv("JOURNAL_DATA_DIR", dir);
  data = await import("../src/db");
  route = await import("../src/app/api/mcp/route");
  management = await import("../src/app/api/settings/mcp/route");
  auth = await import("../src/server/auth");
  ({ middleware } = await import("../src/middleware"));
  const { db, accounts, trades, journalDays, settings } = data;
  db.insert(settings).values({ key: "timeZone", value: "Europe/Amsterdam" }).run();
  db.insert(accounts)
    .values([
      { id: "main", name: "Test", kind: "manual", createdAt: "2026-01-01" },
      { id: "other", name: "Other", kind: "manual", createdAt: "2026-01-01" },
    ])
    .run();
  const trade = {
    accountId: "main",
    symbol: "ES",
    direction: "long" as const,
    status: "win" as const,
    openedAt: "2026-05-01T21:00:00Z",
    closedAt: "2026-05-01T23:00:00Z",
    quantity: 1,
    openQuantity: 0,
    executionCount: 2,
    executionIdsJson: "[]",
    exitsJson: "[]",
    avgEntry: 100,
    avgExit: 105,
    netPnl: 4,
    grossPnl: 5,
    fees: 1,
    tagsJson: '["breakout"]',
    notes: "Waited for the retest",
  };
  db.insert(trades)
    .values([
      { ...trade, key: "trade-a" },
      { ...trade, key: "trade-b", tradingViewUrl: "https://www.tradingview.com/x/source/" },
      { ...trade, key: "trade-c", symbol: "NQ" },
      { ...trade, key: "trade-d", accountId: "other" },
    ])
    .run();
  db.insert(journalDays)
    .values({ date: "2026-05-02", note: "Review the first entry", updatedAt: "2026-05-02" })
    .run();
});

beforeEach(() => {
  vi.stubEnv("JOURNAL_PASSWORD", "installation-only-password");
  vi.stubEnv("JOURNAL_MCP_TOKEN", token);
});

afterAll(() => {
  data?.closeDb();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

function request(method: string, params?: object, headers: Record<string, string> = {}) {
  return route.POST(
    new Request(url, {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
}

async function call(name: string, args: object, credential = token) {
  const response = await request(
    "tools/call",
    { name, arguments: args },
    { Authorization: `Bearer ${credential}` },
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return (await response.json()).result;
}

it("only writers can sync a connected Bitunix account", async () => {
  const service = await import("../src/server/mcp-connections");
  const writer = service.createMcpConnection("Sync test", "read-write")!;
  const sync = vi.spyOn(await import("../src/server/sync"), "syncAccount");
  const { db, accounts } = data;
  const accountId = "test-bitunix";
  db.insert(accounts)
    .values({
      id: accountId,
      name: "Test",
      kind: "sync",
      broker: "bitunix",
      createdAt: "2026-01-01",
    })
    .run();
  try {
    sync.mockRejectedValue(new Error("private broker details"));
    expect((await call("sync_account", { accountId })).isError).toBe(true);
    expect((await call("sync_account", { accountId: "main" }, writer.token)).isError).toBe(true);
    expect(sync).not.toHaveBeenCalled();
    const failed = await call("sync_account", { accountId }, writer.token);
    expect(failed.isError).toBe(true);
    expect(JSON.stringify(failed)).not.toContain("private broker details");
    sync.mockResolvedValue({
      accountId,
      inserted: 1,
      duplicates: 0,
      skipped: 0,
      skippedReasons: [],
      fetched: 1,
      positions: 1,
      openOrders: 2,
      equity: 1200,
      syncedAt: "2026-12-25T18:00:00Z",
    });
    const response = await call("sync_account", { accountId }, writer.token);
    expect(sync).toHaveBeenCalledWith(accountId);
    expect(response.structuredContent).toEqual({
      accountId,
      inserted: 1,
      positions: 1,
      openOrders: 2,
      syncedAt: "2026-12-25T18:00:00Z",
    });
  } finally {
    sync.mockRestore();
    service.revokeMcpConnection(writer.connection.id);
    const { eq } = await import("drizzle-orm");
    db.delete(accounts).where(eq(accounts.id, accountId)).run();
  }
});

it("requires explicit opt-in and the MCP token, regardless of browser access", async () => {
  vi.stubEnv("JOURNAL_MCP_TOKEN", "");
  expect((await request("tools/list")).status).toBe(404);
  vi.stubEnv("JOURNAL_MCP_TOKEN", token);
  for (const Authorization of [
    "",
    `Bearer ${"b".repeat(64)}`,
    "Bearer installation-only-password",
  ]) {
    expect((await request("tools/list", {}, { Authorization })).status).toBe(401);
  }
  expect((await request("tools/list", {}, { Origin: "https://untrusted.invalid" })).status).toBe(
    403,
  );
  expect((await route.GET(new Request(url))).status).toBe(401);
  expect(middleware(new NextRequest(url)).headers.get("x-middleware-next")).toBe("1");
  expect(
    middleware(
      new NextRequest("http://localhost:3000/api/trades", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ).status,
  ).toBe(401);
});

it("lets the login logo load without unlocking other paths", () => {
  const visit = (path: string) => middleware(new NextRequest(`http://localhost:3000${path}`));
  expect(visit("/tradejournal-tj-rounded.png").headers.get("x-middleware-next")).toBe("1");
  expect(visit("/bird-logo.png").status).toBe(307);
  expect(visit("/api/settings/mcp").status).toBe(401);
});

it("initializes and exposes only read-only tools for the legacy token", async () => {
  const initialize = await request("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });
  expect((await initialize.json()).result.serverInfo.name).toBe("traderjourney");
  const list = await request("tools/list");
  const { tools } = (await list.json()).result;
  expect(tools.map((tool: { name: string }) => tool.name).sort()).toEqual([
    "get_journal_attachment",
    "get_journal_day",
    "get_mcp_guide",
    "get_missed_trade",
    "get_missed_trade_snapshot",
    "get_trade",
    "get_trade_snapshot",
    "get_weekly_review",
    "list_journal_attachments",
    "list_missed_trades",
    "list_note_templates",
    "list_strategies",
    "list_summary_blocks",
    "list_trades",
    "preview_summary_block",
  ]);
  expect(
    tools.every(
      (tool: { annotations: { readOnlyHint: boolean } }) => tool.annotations.readOnlyHint,
    ),
  ).toBe(true);
});

it("exposes the source independently and serves the original stored snapshot over MCP", async () => {
  const key = "trade-b";
  const source = "https://www.tradingview.com/x/source/";
  const detail = async () => (await call("get_trade", { key })).structuredContent.trade;
  expect(await detail()).toMatchObject({
    tradingViewUrl: source,
    hasSnapshot: false,
    snapshotUrl: null,
  });
  expect((await call("get_trade_snapshot", { key })).isError).toBe(true);
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==",
    "base64",
  );
  data.db
    .insert(data.snapshots)
    .values({
      id: "test-image",
      ownerType: "trade",
      ownerId: key,
      data: bytes,
      mime: "image/png",
      size: bytes.length,
      createdAt: "2026-05-02",
    })
    .run();
  const snapshotUrl = "http://localhost:3000/api/snapshots/trade/trade-b";
  expect(await detail()).toMatchObject({ tradingViewUrl: source, hasSnapshot: true, snapshotUrl });
  const [view] = (await call("get_trade_snapshot", { key })).content;
  expect(view).toMatchObject({ type: "image", mimeType: "image/png" });
  expect(Buffer.from(view.data, "base64")).toEqual(bytes);
  const [file] = (await call("get_trade_snapshot", { key, mode: "download" })).content;
  expect(file).toMatchObject({
    type: "resource",
    resource: { uri: snapshotUrl, mimeType: "image/png" },
  });
  expect(Buffer.from(file.resource.blob, "base64")).toEqual(bytes);
});

it("lists missed trades by journal date and symbol, and reads their notes and original snapshots", async () => {
  const { db, missedTrades, snapshots } = data;
  const tradingViewUrl = "https://www.tradingview.com/x/missed/";
  db.insert(missedTrades)
    .values([
      {
        id: "missed-a",
        symbol: "ES",
        observedAt: "2026-05-04",
        createdAt: "2026-05-06",
        notes: "Missed the retest",
        tradingViewUrl,
      },
      { id: "missed-b", symbol: "ES", observedAt: "2026-05-04", createdAt: "2026-05-06" },
      { id: "missed-c", symbol: "NQ", observedAt: "2026-05-04", createdAt: "2026-05-06" },
      { id: "missed-d", symbol: "ES", observedAt: "2026-05-05", createdAt: "2026-05-06" },
    ])
    .run();
  const args = { from: "2026-05-04", to: "2026-05-04", symbol: "es", limit: 1 };
  const first = (await call("list_missed_trades", args)).structuredContent;
  expect(first).toMatchObject({
    timeZone: "Europe/Amsterdam",
    total: 2,
    nextOffset: 1,
    missedTrades: [{ id: "missed-a" }],
  });
  expect(first.missedTrades[0]).not.toHaveProperty("notes");
  expect(
    (await call("list_missed_trades", { ...args, offset: 1 })).structuredContent,
  ).toMatchObject({ nextOffset: null, missedTrades: [{ id: "missed-b" }] });
  expect((await call("list_missed_trades", { from: args.to, to: "2026-05-03" })).isError).toBe(
    true,
  );

  const id = "missed-a";
  const detail = async () => (await call("get_missed_trade", { id })).structuredContent.missedTrade;
  expect(await detail()).toMatchObject({
    notes: "Missed the retest",
    tradingViewUrl,
    hasSnapshot: false,
  });
  expect((await call("get_missed_trade_snapshot", { id })).isError).toBe(true);
  expect((await call("get_missed_trade", { id: "trade-b" })).isError).toBe(true);
  expect((await call("get_missed_trade_snapshot", { id: "trade-b" })).isError).toBe(true);
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg==",
    "base64",
  );
  db.insert(snapshots)
    .values({
      id: "missed-image",
      ownerType: "missed",
      ownerId: id,
      data: bytes,
      mime: "image/png",
      size: bytes.length,
      createdAt: "2026-05-06",
    })
    .run();
  const snapshotUrl = "http://localhost:3000/api/snapshots/missed/missed-a";
  expect(await detail()).toMatchObject({ hasSnapshot: true, snapshotUrl });
  expect((await call("get_missed_trade_snapshot", { id })).content).toEqual([
    { type: "image", mimeType: "image/png", data: bytes.toString("base64") },
  ]);
  expect((await call("get_missed_trade_snapshot", { id, mode: "download" })).content).toEqual([
    {
      type: "resource",
      resource: { uri: snapshotUrl, mimeType: "image/png", blob: bytes.toString("base64") },
    },
  ]);
});

it("protects note and strategy writes and persists validated assessments for both trade types", async () => {
  const service = await import("../src/server/mcp-connections");
  const writer = service.createMcpConnection("Trade editor", "read-write")!;
  const write = (name: string, args: object) => call(name, args, writer.token);
  const { db, missedTrades, playbooks } = data;
  db.insert(missedTrades)
    .values({
      id: "missed-editor",
      symbol: "ES",
      observedAt: "2026-05-06",
      createdAt: "2026-05-06",
    })
    .run();
  db.insert(playbooks)
    .values([
      {
        id: "retest",
        name: "Retest",
        rulesJson: '["Wait","Check volume"]',
        createdAt: "2026-05-06",
      },
      { id: "breakout", name: "Breakout", rulesJson: '["Wait"]', createdAt: "2026-05-06" },
    ])
    .run();
  try {
    expect((await call("list_strategies", {})).structuredContent.strategies).toContainEqual(
      expect.objectContaining({ id: "retest", name: "Retest", rules: ["Wait", "Check volume"] }),
    );
    for (const [type, id, note] of [
      ["trade", "trade-c", "Waited for the retest"],
      ["missed", "missed-editor", ""],
    ]) {
      const scope = { type, id };
      const detail = async () => {
        const { structuredContent } =
          type === "trade"
            ? await call("get_trade", { key: id })
            : await call("get_missed_trade", { id });
        return structuredContent.trade ?? structuredContent.missedTrade;
      };
      const replace = { scope, expectedNotes: note, notes: "Edited note" };
      const select = { scope, strategyId: "retest" };
      const assess = {
        ...select,
        checks: [
          { rule: "Wait", followed: true },
          { rule: "Check volume", followed: false },
        ],
      };
      for (const [name, args] of [
        ["replace_trade_notes", replace],
        ["set_trade_strategy", select],
        ["assess_trade_rules", assess],
      ] as const) {
        expect((await call(name, args)).isError).toBe(true);
      }
      expect((await write("replace_trade_notes", replace)).isError).toBeUndefined();
      expect(
        (await write("replace_trade_notes", { ...replace, notes: "Stale edit" })).isError,
      ).toBe(true);
      expect(await detail()).toMatchObject({
        notes: replace.notes,
        strategy: null,
        ruleChecks: [],
      });
      expect(
        (await write("set_trade_strategy", { ...select, strategyId: "unknown" })).isError,
      ).toBe(true);
      expect((await write("set_trade_strategy", select)).isError).toBeUndefined();
      expect(
        (await write("assess_trade_rules", { ...assess, strategyId: "breakout" })).isError,
      ).toBe(true);
      expect(
        (
          await write("assess_trade_rules", {
            ...assess,
            checks: [assess.checks[0], { rule: "Unknown", followed: true }],
          })
        ).isError,
      ).toBe(true);
      expect((await detail()).ruleChecks).toEqual([
        { rule: "Wait", followed: null },
        { rule: "Check volume", followed: null },
      ]);
      expect((await write("assess_trade_rules", assess)).isError).toBeUndefined();
      expect(await detail()).toMatchObject({
        strategy: { id: "retest", name: "Retest" },
        ruleChecks: assess.checks,
      });
      expect(
        (
          await write("assess_trade_rules", {
            ...assess,
            checks: [{ rule: "Wait", followed: null }],
          })
        ).isError,
      ).toBeUndefined();
      expect((await detail()).ruleChecks).toEqual([
        { rule: "Wait", followed: null },
        { rule: "Check volume", followed: false },
      ]);
      await write("set_trade_strategy", { ...select, strategyId: "breakout" });
      expect((await detail()).ruleChecks).toEqual([{ rule: "Wait", followed: null }]);
      await write("set_trade_strategy", select);
      expect((await detail()).ruleChecks[1].followed).toBe(type === "trade" ? false : null);
      await write("set_trade_strategy", { ...select, strategyId: null });
      expect(await detail()).toMatchObject({ strategy: null, ruleChecks: [] });
      expect(
        (
          await write("replace_trade_notes", {
            ...replace,
            expectedNotes: replace.notes,
            notes: "",
          })
        ).isError,
      ).toBeUndefined();
      expect(await detail()).toMatchObject({ notes: "" });
    }
  } finally {
    service.revokeMcpConnection(writer.connection.id);
  }
});

it("tests the MCP handshake without granting browser access to the MCP endpoint", async () => {
  const probe = (candidate: string, origin = "http://localhost:3000") =>
    management.PUT(
      new Request(managerUrl, {
        method: "PUT",
        headers: { origin, host: "localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ token: candidate }),
      }),
    );
  expect((await probe(token)).status).toBe(401);
  session.mockReturnValue({ value: auth.sessionToken() });
  try {
    const writer = (await import("../src/server/mcp-connections")).createMcpConnection(
      "Probe",
      "read-write",
    );
    if (!writer) throw new Error("Expected a free MCP connection slot");
    const before = data.db.select().from(data.notes).all();
    expect((await probe(writer.token, "https://untrusted.invalid")).status).toBe(403);
    expect((await probe("not-a-token")).status).toBe(400);
    expect(await (await probe(writer.token)).json()).toEqual({ connected: true });
    expect(data.db.select().from(data.notes).all()).toEqual(before);
    (await import("../src/server/mcp-connections")).revokeMcpConnection(writer.connection.id);
    const revoked = await probe(writer.token);
    expect(revoked.status).toBe(422);
    expect(await revoked.text()).not.toContain(writer.token);
  } finally {
    session.mockReset();
  }
});

it("pauses both token types without replacing them and caps managed connections at five", async () => {
  const service = await import("../src/server/mcp-connections");
  const previous = service.listMcpConnections().connections.length;
  const ids: string[] = [];
  const manage = (method: "POST" | "PATCH", body: object) =>
    management[method](
      new Request(managerUrl, {
        method,
        headers: {
          origin: "http://localhost:3000",
          host: "localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  session.mockReturnValue({ value: auth.sessionToken() });
  try {
    let latest;
    const tokens: string[] = [];
    for (let i = previous; i < 5; i++) {
      const response = await manage("POST", { name: `Slot ${i}`, access: "read" });
      expect(response.status).toBe(201);
      latest = await response.json();
      ids.push(latest.connection.id);
      tokens.push(latest.token);
    }
    const managed = { Authorization: `Bearer ${latest.token}` };
    const other = { Authorization: `Bearer ${tokens[0]}` };
    const id = latest.connection.id;
    expect((await manage("PATCH", { id: "missing", enabled: false })).status).toBe(404);
    expect((await manage("PATCH", { id, enabled: "false" })).status).toBe(400);
    expect((await manage("PATCH", { id, enabled: false })).status).toBe(200);
    expect(service.listMcpConnections().connections[0]).toMatchObject({ id, enabled: false });
    expect((await request("tools/list", {}, managed)).status).toBe(401);
    expect((await request("tools/list", {}, other)).status).toBe(200);
    expect((await manage("POST", { name: "Overflow", access: "read" })).status).toBe(409);
    expect((await manage("PATCH", { enabled: false })).status).toBe(200);
    expect(service.listMcpConnections()).toMatchObject({ enabled: false });
    expect(service.listMcpConnections().connections).toHaveLength(5);
    expect((await request("tools/list")).status).toBe(404);
    expect((await request("tools/list", {}, managed)).status).toBe(404);
    expect((await manage("PATCH", { enabled: true })).status).toBe(200);
    expect((await request("tools/list")).status).toBe(200);
    expect((await request("tools/list", {}, managed)).status).toBe(401);
    expect((await manage("PATCH", { id, enabled: true })).status).toBe(200);
    expect((await request("tools/list", {}, managed)).status).toBe(200);
    service.revokeMcpConnection(ids.pop()!);
    const replacement = await manage("POST", { name: "Replacement", access: "read" });
    expect(replacement.status).toBe(201);
    ids.push((await replacement.json()).connection.id);
  } finally {
    service.setMcpEnabled(true);
    ids.forEach(service.revokeMcpConnection);
    session.mockReset();
  }
});

it("previews a formula, changes only the intended slot and rejects stale or unauthorized writes", async () => {
  const service = await import("../src/server/mcp-connections");
  const writer = service.createMcpConnection("Summary test", "read-write")!;
  try {
    const args = {
      page: "journal",
      slot: 3,
      definition: {
        title: "Average daily R",
        unit: "R",
        symbol: "Σ",
        color: "#006300",
        decimalSeparator: ",",
        terms: [{ field: "realizedR", aggregate: "sum", daily: "average" }],
      },
    };
    const read = async () =>
      (await call("list_summary_blocks", { page: "journal" })).structuredContent.blocks;
    const before = await read();
    const preview = (await call("preview_summary_block", args)).structuredContent;
    expect(preview.previous).toBe("According to Daily Bias");
    expect(await read()).toEqual(before);
    const replace = { ...args, previewId: preview.previewId };
    expect((await call("replace_summary_block", replace)).isError).toBe(true);
    const write = async () =>
      (
        await (
          await request(
            "tools/call",
            { name: "replace_summary_block", arguments: replace },
            { Authorization: `Bearer ${writer.token}` },
          )
        ).json()
      ).result;
    expect((await write()).structuredContent.slot).toBe(3);
    expect((await write()).isError).toBe(true);
    const after = await read();
    expect(after[2].definition).toEqual(args.definition);
    expect(after.map((v: { title: string }) => v.title)).toEqual([
      before[0].title,
      before[1].title,
      "Average daily R",
      before[3].title,
    ]);
    expect((await call("preview_summary_block", { ...args, page: "missed" })).isError).toBe(true);
    expect(
      (
        await call("preview_summary_block", {
          ...args,
          page: "trades",
          definition: {
            title: "Average net",
            unit: "number",
            terms: [{ stat: "netPnl" }, { stat: "closedTrades" }],
            operators: ["divide"],
          },
        })
      ).structuredContent.sample.value,
    ).toBe(4);
  } finally {
    service.revokeMcpConnection(writer.connection.id);
  }
});

it("creates a scoped editor template only with Read/Write", async () => {
  const service = await import("../src/server/mcp-connections");
  const writer = service.createMcpConnection("Template writer", "read-write");
  if (!writer) throw new Error("Expected a free MCP connection slot");
  const args = { name: "Trade reflection", markdown: "## Entry\n## Exit", scopes: ["trade"] };
  const check = async (name: string, args: object, token?: string) =>
    (
      await (
        await request(
          "tools/call",
          { name, arguments: args },
          token ? { Authorization: `Bearer ${token}` } : {},
        )
      ).json()
    ).result;
  try {
    expect(await check("create_note_template", args)).toMatchObject({ isError: true });
    expect(
      await check("create_note_template", { ...args, scopes: ["all", "trade"] }, writer.token),
    ).toMatchObject({ isError: true });
    const { id } = (await check("create_note_template", args, writer.token)).structuredContent;
    expect(
      (await check("list_note_templates", { scope: "trade" })).structuredContent.templates,
    ).toContainEqual({ id, name: args.name, content: args.markdown, scopes: ["trade"] });
    expect(
      (await check("list_note_templates", { scope: "journal" })).structuredContent.templates,
    ).not.toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
  } finally {
    service.revokeMcpConnection(writer.connection.id);
  }
});

it("manages independent tokens and only allows Read/Write to add weekly reviews", async () => {
  const manage = (method: "POST" | "DELETE", body: object, origin = "http://localhost:3000") =>
    management[method](
      new Request(managerUrl, {
        method,
        body: JSON.stringify(body),
        headers: { host: "localhost:3000", origin, "content-type": "application/json" },
      }),
    );
  const write = { name: "Writer", access: "read-write" };
  expect((await manage("POST", write)).status).toBe(401);
  vi.stubEnv("JOURNAL_PASSWORD", "");
  expect((await manage("POST", write)).status).toBe(403);
  vi.stubEnv("JOURNAL_PASSWORD", "installation-only-password");
  session.mockReturnValue({ value: auth.sessionToken() });
  expect((await manage("POST", write, "https://elsewhere.invalid")).status).toBe(403);
  const writer = await (await manage("POST", write)).json();
  const reader = await (await manage("POST", { name: "Reader", access: "read" })).json();
  expect(writer.token).toMatch(/^[a-f0-9]{64}$/);
  expect(writer.token).not.toBe(reader.token);
  const catalog = await (await management.GET()).text();
  expect(catalog).toContain("Writer");
  expect(catalog).not.toContain(writer.token);
  expect(catalog).not.toContain("tokenHash");

  const review = { weekStart: "2026-05-04", markdown: "# Week review\nKeep a checklist." };
  const invoke = async (credential: string, name: string, args: object) =>
    (
      await (
        await request(
          "tools/call",
          { name, arguments: args },
          { Authorization: `Bearer ${credential}` },
        )
      ).json()
    ).result;
  expect((await invoke(reader.token, "get_mcp_guide", {})).structuredContent).toMatchObject({
    access: "read",
  });
  expect(await invoke(reader.token, "save_weekly_review", review)).toMatchObject({ isError: true });
  expect(
    await invoke(writer.token, "save_weekly_review", { ...review, weekStart: "2026-05-05" }),
  ).toMatchObject({ isError: true });
  expect(
    data.db
      .select()
      .from(data.folders)
      .all()
      .some((row) => row.name === "Weekly AI reviews"),
  ).toBe(false);
  const change = { key: "trade-b", remove: ["breakout"], add: ["retest"] };
  const day = { date: "2026-05-03" };
  const paragraph = { ...day, note: "Morning plan" };
  const pdf = Buffer.from("%PDF-1.7\n%%EOF");
  const file = { ...day, name: "plan.pdf", base64: pdf.toString("base64") };
  expect(await invoke(reader.token, "append_journal_day_note", paragraph)).toMatchObject({
    isError: true,
  });
  expect(await invoke(reader.token, "add_journal_day_attachment", file)).toMatchObject({
    isError: true,
  });
  for (const note of [paragraph.note, "Evening review"]) {
    expect(await invoke(writer.token, "append_journal_day_note", { ...day, note })).toMatchObject({
      structuredContent: { appended: true },
    });
  }
  expect((await call("get_journal_day", day)).structuredContent.note).toBe(
    "Morning plan\n\nEvening review",
  );
  expect(
    await invoke(writer.token, "add_journal_day_attachment", { ...file, base64: "dGV4dA==" }),
  ).toMatchObject({
    isError: true,
  });
  const uploaded = (await invoke(writer.token, "add_journal_day_attachment", file))
    .structuredContent;
  expect(data.db.select().from(data.attachments).all()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: uploaded.id,
        ownerType: "day",
        ownerId: day.date,
        name: file.name,
        mime: "application/pdf",
        data: pdf,
      }),
    ]),
  );
  expect(await invoke(reader.token, "update_trade_tags", change)).toMatchObject({ isError: true });
  expect(await invoke(writer.token, "update_trade_tags", { ...change, add: [" "] })).toMatchObject({
    isError: true,
  });
  expect(
    (await invoke(writer.token, "update_trade_tags", { key: change.key, add: ["ES"] }))
      .structuredContent.tags,
  ).toEqual(["breakout", "ES"]);
  expect((await invoke(writer.token, "update_trade_tags", change)).structuredContent.tags).toEqual([
    "ES",
    "retest",
  ]);
  expect((await call("get_trade", { key: change.key })).structuredContent.trade).toMatchObject({
    tags: ["ES", "retest"],
    notes: "Waited for the retest",
  });
  const note = { key: change.key, note: "Entered after confirmation." };
  expect(await invoke(reader.token, "append_trade_note", note)).toMatchObject({ isError: true });
  expect(await invoke(writer.token, "append_trade_note", note)).toMatchObject({
    structuredContent: { key: note.key, appended: true },
  });
  for (const invalid of ["   ", "x".repeat(100000)]) {
    expect(
      await invoke(writer.token, "append_trade_note", { ...note, note: invalid }),
    ).toMatchObject({
      isError: true,
    });
  }
  expect((await call("get_trade", { key: note.key })).structuredContent.trade.notes).toBe(
    `Waited for the retest\n\n${note.note}`,
  );
  const saved = (await invoke(writer.token, "save_weekly_review", review)).structuredContent;
  expect(saved).toMatchObject({ created: true });
  expect(
    (await invoke(writer.token, "save_weekly_review", review)).structuredContent,
  ).toMatchObject({ ...saved, created: false });
  expect(
    await invoke(writer.token, "save_weekly_review", { ...review, markdown: "Overwrite" }),
  ).toMatchObject({ isError: true });
  const next = (
    await invoke(writer.token, "save_weekly_review", { ...review, weekStart: "2026-05-11" })
  ).structuredContent;
  expect(next).toMatchObject({ folderId: saved.folderId, created: true });
  expect(data.db.select().from(data.notes).all()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: saved.id, folderId: saved.folderId, content: review.markdown }),
    ]),
  );
  const week = { weekStart: review.weekStart };
  const missing = { weekStart: "2026-05-18" };
  const weekFile = { ...week, name: file.name, base64: file.base64 };
  const update = { ...week, markdown: "Revised <plan>" };
  for (const [name, args] of [
    ["update_weekly_review", update],
    ["add_weekly_review_attachment", weekFile],
    ["remove_weekly_review_attachment", { ...week, id: uploaded.id }],
  ] as const) {
    expect(await invoke(reader.token, name, args)).toMatchObject({ isError: true });
  }
  expect(
    await invoke(writer.token, "update_weekly_review", { ...update, ...missing }),
  ).toMatchObject({ isError: true });
  expect(
    await invoke(writer.token, "add_weekly_review_attachment", { ...weekFile, ...missing }),
  ).toMatchObject({ isError: true });
  const attached = (await invoke(writer.token, "add_weekly_review_attachment", weekFile))
    .structuredContent;
  expect(attached).toMatchObject({ ...week, name: file.name, mime: "application/pdf" });
  expect(await invoke(writer.token, "update_weekly_review", update)).toMatchObject({
    structuredContent: { updated: true },
  });
  expect(await invoke(reader.token, "get_weekly_review", week)).toMatchObject({
    structuredContent: { id: saved.id, markdown: "Revised &lt;plan>" },
  });
  for (const args of [
    { weekStart: "2026-05-11", id: attached.id },
    { ...week, id: uploaded.id },
  ]) {
    expect(await invoke(writer.token, "remove_weekly_review_attachment", args)).toMatchObject({
      isError: true,
    });
  }
  const files = async () =>
    (await invoke(reader.token, "list_journal_attachments", { scope: week })).structuredContent;
  expect((await files()).attachments).toContainEqual(expect.objectContaining({ id: attached.id }));
  expect(
    await invoke(writer.token, "remove_weekly_review_attachment", { ...week, id: attached.id }),
  ).toMatchObject({ structuredContent: { removed: true } });
  expect((await files()).attachments).not.toContainEqual(
    expect.objectContaining({ id: attached.id }),
  );
  expect((await manage("DELETE", { id: writer.connection.id })).status).toBe(200);
  expect(
    (await request("tools/list", {}, { Authorization: `Bearer ${writer.token}` })).status,
  ).toBe(401);
  expect(
    (await request("tools/list", {}, { Authorization: `Bearer ${reader.token}` })).status,
  ).toBe(200);
  session.mockReset();
});

it("filters by journal-local day, account and symbol, with stable paging", async () => {
  const filters = {
    from: "2026-05-02",
    to: "2026-05-02",
    accountId: "main",
    symbol: "es",
    limit: 1,
  };
  const first = (await call("list_trades", filters)).structuredContent;
  expect(first).toMatchObject({ timeZone: "Europe/Amsterdam", total: 2, nextOffset: 1 });
  expect(first.trades[0]).toMatchObject({ key: "trade-a", netPnl: 4, status: "win" });
  expect(first.trades[0]).not.toHaveProperty("notes");
  const second = (await call("list_trades", { ...filters, offset: 1 })).structuredContent;
  expect(second).toMatchObject({ nextOffset: null, trades: [{ key: "trade-b" }] });
});

it("reads trade and day notes with file metadata but without internal fields", async () => {
  const detail = (await call("get_trade", { key: "trade-a" })).structuredContent;
  expect(detail.trade).toMatchObject({ notes: "Waited for the retest", tags: ["breakout"] });
  expect(Object.keys(detail.trade)).not.toContain("executionIdsJson");
  const day = (await call("get_journal_day", { date: "2026-05-02" })).structuredContent;
  expect(day).toMatchObject({ date: "2026-05-02", note: "Review the first entry" });
  expect(Array.isArray(day.attachments)).toBe(true);
});

it("reads scoped daily images and weekly PDFs over read-only MCP, including file-only days", async () => {
  const date = "2026-09-10",
    weekStart = "2026-09-07";
  const { saveWeeklyReview } = await import("../src/server/weekly-review");
  const review = saveWeeklyReview(weekStart, "Review");
  if (!("id" in review)) throw new Error("Missing test review");
  const files = [
    {
      id: "daily-chart",
      ownerType: "day" as const,
      ownerId: date,
      name: "chart.png",
      mime: "image/png",
      data: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTXsAAAAASUVORK5CYII=",
        "base64",
      ),
    },
    {
      id: "weekly-report",
      ownerType: "note" as const,
      ownerId: review.id,
      name: "review.pdf",
      mime: "application/pdf",
      data: Buffer.from("%PDF-1.4\n%%EOF"),
    },
  ];
  for (const file of files)
    data.db
      .insert(data.attachments)
      .values({ ...file, size: file.data.length, createdAt: date })
      .run();
  for (const [index, file] of files.entries()) {
    const scope = index ? { weekStart } : { date };
    const meta = { id: file.id, name: file.name, mime: file.mime, size: file.data.length };
    expect(
      (await call("list_journal_attachments", { scope })).structuredContent.attachments,
    ).toEqual([meta]);
    if (!index)
      expect((await call("get_journal_day", { date })).structuredContent).toMatchObject({
        exists: true,
        attachments: [meta],
      });
    const [item] = (await call("get_journal_attachment", { scope, id: file.id })).content;
    expect(index ? item.resource.blob : item.data).toBe(file.data.toString("base64"));
    expect(index ? item.resource.mimeType : item.mimeType).toBe(file.mime);
    expect(
      (
        await call("get_journal_attachment", {
          scope: index ? { date } : { weekStart },
          id: file.id,
        })
      ).isError,
    ).toBe(true);
  }
  expect((await call("list_journal_attachments", { scope: { weekStart: date } })).isError).toBe(
    true,
  );
});

it("rejects invalid inputs and unknown trade keys", async () => {
  expect(await call("get_journal_day", { date: "2026-02-30" })).toMatchObject({ isError: true });
  expect(await call("list_trades", { from: "2026-06-01", to: "2026-05-01" })).toMatchObject({
    isError: true,
  });
  expect(await call("list_trades", { limit: 1000 })).toMatchObject({ isError: true });
  expect(await call("get_trade", { key: "missing" })).toMatchObject({ isError: true });
});
