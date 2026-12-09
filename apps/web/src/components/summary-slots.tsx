"use client";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MonetaryValue } from "./privacy";

export type SummaryValues = ({
  title: string;
  value: number | null;
  unit: "percent" | "R" | "number";
  sensitive: boolean;
} | null)[];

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
      const formatted =
        block.value == null
          ? "—"
          : new Intl.NumberFormat(undefined, {
              style: block.unit === "percent" ? "percent" : "decimal",
              maximumFractionDigits: 2,
            }).format(block.value) + (block.unit === "R" ? " R" : "");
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
