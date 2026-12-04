"use client";
import { Children, type ReactNode } from "react";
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
  children,
}: {
  blocks?: SummaryValues;
  children: ReactNode;
}) {
  return Children.map(children, (original, index) => {
    const block = blocks?.[index];
    if (!block) return original;
    const formatted =
      block.value == null
        ? "—"
        : new Intl.NumberFormat(undefined, {
            style: block.unit === "percent" ? "percent" : "decimal",
            maximumFractionDigits: 2,
          }).format(block.value) + (block.unit === "R" ? " R" : "");
    return (
      <Card>
        <CardHeader>
          <CardTitle>{block.title}</CardTitle>
        </CardHeader>
        <CardContent>
          <span className="text-xl font-semibold tnum">
            {block.sensitive ? <MonetaryValue>{formatted}</MonetaryValue> : formatted}
          </span>
        </CardContent>
      </Card>
    );
  });
}
