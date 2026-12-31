"use client";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MonetaryValue } from "./privacy";
import { pnlClass } from "@/lib/utils";
import type { Definition } from "@/server/summary-formula";

type SummaryValue = Pick<Definition, "title" | "unit" | "symbol" | "color" | "decimalSeparator"> & {
  value: number | null;
  sensitive: boolean;
};
export type SummaryValues = (SummaryValue | null)[];

function formattedValue({ value, unit, symbol, color, decimalSeparator }: SummaryValue) {
  if (value == null) return "—";
  const locale =
    decimalSeparator === "." ? "en-US" : decimalSeparator === "," ? "de-DE" : undefined;
  const signed = color === "pnl";
  const formatter = new Intl.NumberFormat(locale, {
    style: unit === "percent" ? "percent" : "decimal",
    signDisplay: signed ? "exceptZero" : "auto",
    minimumFractionDigits: symbol ? 2 : 0,
    maximumFractionDigits: 2,
  });
  const text =
    formatter.format(value).replace(/^([+-]?)/, (_, sign) => sign + (symbol ?? "")) +
    (unit === "R" ? " R" : "");
  if (!color) return text;
  return signed ? (
    <span className={pnlClass(value)}>{text}</span>
  ) : (
    <span style={{ color }}>{text}</span>
  );
}

export function SummarySlots({
  blocks,
  defaults,
  journal = false,
}: {
  blocks?: SummaryValues;
  defaults: { title: string; value: ReactNode; detail?: ReactNode }[];
  journal?: boolean;
}) {
  return defaults.map((original, index) => {
    const block = blocks?.[index];
    const title = block?.title ?? original.title;
    let value = original.value;
    if (block) {
      const formatted = formattedValue(block);
      value = block.sensitive ? <MonetaryValue>{formatted}</MonetaryValue> : formatted;
    }
    if (journal)
      return (
        <Card key={original.title}>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">{title}</p>
            <p className="mt-1 text-2xl font-semibold tnum">{value}</p>
          </CardContent>
        </Card>
      );
    return (
      <Card key={original.title}>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent>
          <span className="text-xl font-semibold tnum">{value}</span>
          {!block && original.detail != null && (
            <span className="ml-2 text-xs text-muted-foreground">{original.detail}</span>
          )}
        </CardContent>
      </Card>
    );
  });
}
