import type { Missed } from "./types";

export const dateKey = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value.slice(0, 10) : parsed.toISOString().slice(0, 10);
};

export const formatDate = (value: string) => {
  const key = dateKey(value);
  const parsed = new Date(`${key}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? key : parsed.toLocaleDateString();
};

export const rulesFollowedPercent = (row: Missed) =>
  row.ruleReview.assessed > 0
    ? Math.round((row.ruleReview.followed / row.ruleReview.assessed) * 100)
    : null;
