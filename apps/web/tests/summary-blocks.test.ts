import { expect, it } from "vitest";
import { calculate, definitionSchema } from "@/server/summary-formula";
import { blockValue } from "@/server/summary-blocks";

it("displays the saved journal net P&L total in dollars and keeps it private", () => {
  const definition = definitionSchema.parse({
    title: "Total Net P&L",
    unit: "number",
    terms: [{ field: "netPnl", aggregate: "sum" }],
  });
  expect(blockValue("journal", definition, [{ day: "A", netPnl: 42.14 }], {})).toMatchObject({
    symbol: "$",
    decimalSeparator: ".",
    color: "pnl",
    value: 42.14,
    sensitive: true,
  });
});

it("uses the supplied display options and rejects invalid colors and separators", () => {
  const options = { symbol: "€", color: "#006300", decimalSeparator: "," };
  const definition = definitionSchema.parse({
    title: "Total Net P&L",
    unit: "number",
    terms: [{ field: "netPnl", aggregate: "sum" }],
    ...options,
  });
  expect(blockValue("journal", definition, [], {})).toMatchObject(options);
  expect(definitionSchema.safeParse({ ...definition, color: "url(x)" }).success).toBe(false);
  expect(definitionSchema.safeParse({ ...definition, decimalSeparator: ";" }).success).toBe(false);
});

it("averages qualifying daily R totals, skipping missing risk without dropping a zero-R day", () => {
  const definition = definitionSchema.parse({
    title: "Average daily R",
    unit: "R",
    terms: [
      {
        field: "realizedR",
        aggregate: "sum",
        daily: "average",
        minPerDay: 2,
        where: [{ field: "routineCompletion", comparison: "gte", value: 0.8 }],
      },
    ],
  });
  const rows = [
    ["A", 2],
    ["A", 4],
    ["A", null],
    ["B", 1],
    ["B", -1],
    ["C", 10],
  ].map(([day, realizedR]) => ({ day: String(day), realizedR, routineCompletion: 1 }));
  expect(
    calculate("journal", definition, [...rows, { day: "D", realizedR: 99, routineCompletion: 0 }]),
  ).toBe(3);
  expect(() => calculate("missed", definition, [])).toThrow(/realizedR/);
});
