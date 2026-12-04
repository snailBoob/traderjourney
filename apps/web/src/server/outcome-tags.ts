import { getSetting, setSetting } from "./settings";
import { newId } from "./ids";

const key = "missedOutcomeTags";
const defaults = [
  { id: "back_to_entry", label: "Back to entry" },
  { id: "extended_to_2r", label: "Extended to 2R" },
];

export function outcomeTags(): { id: string; label: string }[] {
  return [...defaults, ...JSON.parse(getSetting(key) ?? "[]")];
}

// Called inside the same SQLite transaction as the missed trade write.
export function resolveOutcome(label: string): string | null {
  const normalized = label.trim().replace(/\s+/g, " ");
  if (!normalized) return null;
  const tags = outcomeTags();
  const existing = tags.find((tag) => tag.label.toLowerCase() === normalized.toLowerCase());
  if (existing) return existing.id;
  const id = newId();
  setSetting(key, JSON.stringify([...tags.slice(defaults.length), { id, label: normalized }]));
  return id;
}
