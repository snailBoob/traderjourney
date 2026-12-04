import { expect, it } from "vitest";
import { calculate, definitionSchema } from "@/server/summary-formula";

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
