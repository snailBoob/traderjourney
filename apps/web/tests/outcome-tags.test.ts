import { afterAll, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "outcome-tags-"));
vi.stubEnv("JOURNAL_DATA_DIR", dir);
vi.stubEnv("JOURNAL_PASSWORD", "");
const { db, missedTrades, closeDb } = await import("../src/db");
const route = await import("../src/app/api/workspace/[resource]/route");
const ctx = { params: Promise.resolve({ resource: "missed" }) };
const url = "http://localhost/api/workspace/missed";
const read = async (query = "") => (await route.GET(new Request(url + query), ctx)).json();
const edit = (outcomeTag: unknown) =>
  route.POST(
    new Request(url, {
      method: "POST",
      body: JSON.stringify({ id: "old1", symbol: "ES", observedAt: "2026-01-01", outcomeTag }),
    }),
    ctx,
  );
afterAll(() => {
  closeDb();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
it("resolves historical keys without rewriting them, reuses labels, filters by stable keys and allows only one outcome", async () => {
  db.insert(missedTrades)
    .values(
      ["back_to_entry", "extended_to_2r", null].map((outcome, i) => ({
        id: `old${i}`,
        symbol: "ES",
        observedAt: "2026-01-01",
        createdAt: "2026-01-01",
        outcome,
      })),
    )
    .run();
  const legacy = (await read()).trades;
  expect(legacy.map((r: { outcomeTag: string | null }) => r.outcomeTag)).toEqual(
    expect.arrayContaining(["Back to entry", "Extended to 2R", null]),
  );
  const { missedSummary } = await import("../src/lib/missed-summary");
  expect(missedSummary(legacy)).toMatchObject({ backPercent: 33, extendedPercent: 33, total: 3 });
  expect((await edit("  Pullback  ")).status).toBe(200);
  const id = (await read()).trades.find((r: { id: string }) => r.id === "old1").outcome;
  expect((await edit("pullback")).status).toBe(200);
  expect((await read("?status=" + id)).trades).toMatchObject([
    { outcomeTag: "Pullback", tags: [] },
  ]);
  expect((await edit(["A", "B"])).status).toBe(400);
  expect((await edit("")).status).toBe(200);
  expect((await read("?status=" + id)).trades).toEqual([]);
  expect(
    (
      await (
        await route.GET(new Request(url), { params: Promise.resolve({ resource: "outcomes" }) })
      ).json()
    ).outcomes,
  ).toContainEqual({ id, label: "Pullback" });
});
