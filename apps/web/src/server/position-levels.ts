import { execFile } from "node:child_process";
import { join } from "node:path";

type Levels = { stopLoss?: number; profitTarget?: number };

/** Best effort: a missing worker, timeout or unreadable chart must not prevent saving. */
function readLevels(
  bytes: Buffer,
  fields: (keyof Levels)[],
  alternate: boolean,
): Promise<Levels | null> {
  return new Promise((resolve) => {
    const child = execFile(
      process.env.POSITION_OCR_PYTHON || "python3",
      [
        join(process.cwd(), "scripts/read-position-levels.py"),
        ...fields.map((key) => (key === "profitTarget" ? "takeProfit" : key)),
        ...(alternate ? ["--alternate"] : []),
      ],
      { timeout: 12_000, killSignal: "SIGKILL", maxBuffer: 8192 },
      (error, stdout) => {
        if (error) return resolve(null);
        try {
          const raw = JSON.parse(stdout);
          const parsed: Levels = {};
          for (const [field, value] of [
            ["stopLoss", raw.stopLoss],
            ["profitTarget", raw.takeProfit],
          ] as const) {
            if (
              fields.includes(field) &&
              typeof value === "string" &&
              /^\d+\.\d+$/.test(value) &&
              Number.isFinite(Number(value)) &&
              Number(value) > 0
            )
              parsed[field] = Number(value);
          }
          resolve(parsed);
        } catch {
          resolve(null);
        }
      },
    );
    child.stdin?.on("error", () => {}); // Worker may exit before reading the image.
    child.stdin?.end(bytes);
  });
}

export async function recognizePositionLevels(
  bytes: Buffer,
  fields: (keyof Levels)[],
): Promise<Levels> {
  const first = await readLevels(bytes, fields, false);
  const missing = fields.filter((key) => first?.[key] == null);
  if (!missing.length) return first ?? {};
  return { ...first, ...(await readLevels(bytes, missing, first !== null)) };
}
