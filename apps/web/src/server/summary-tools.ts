import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { blockDefinitions, saveBlock } from "./summary-blocks";
import {
  calculate,
  catalog,
  definitionSchema,
  pageSchema,
  type Definition,
  type SummaryPage,
} from "./summary-formula";
import { journalView } from "./journal-view";
import { tradesView } from "./trades-view";
import { missedView } from "./missed-view";

const read = {
  readOnlyHint: true,
  openWorldHint: false,
  idempotentHint: true,
  destructiveHint: false,
};
const reply = (value: Record<string, unknown>) => ({
  structuredContent: value,
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});
const error = (message: string) => ({
  isError: true,
  content: [{ type: "text" as const, text: message }],
});
const shape = {
  page: pageSchema,
  slot: z.number().int().min(1).max(4),
  definition: definitionSchema,
};
function change(page: SummaryPage, slot: number, definition: Definition) {
  calculate(page, definition, []);
  const current = blockDefinitions(page)[slot - 1]!;
  const previewId = createHash("sha256")
    .update(JSON.stringify([page, current, definition]))
    .digest("hex");
  return { current, previewId };
}
export function registerSummaryTools(server: McpServer, writable: boolean) {
  server.registerTool(
    "list_summary_blocks",
    {
      description:
        "List the four numbered slots, current formulas and supported data fields for a page. For ambiguous metrics ask the user what denominator or grouping they intend. Rows are trades (journal: closed trades on matching days). one=1 per row; wins, routineCompletion and rates are fractions. strategy is a playbook ID; missed outcome is a label.",
      annotations: read,
      inputSchema: { page: pageSchema },
    },
    ({ page }) => reply({ blocks: blockDefinitions(page), fields: catalog[page] }),
  );
  server.registerTool(
    "preview_summary_block",
    {
      description:
        "Preview a replacement on actual unfiltered journal data without saving. Show current title, proposed formula, scope and sample value before applying. For Average daily R use field realizedR, aggregate sum, daily average; missing values are excluded. If unsupported explain why; don't substitute a different metric.",
      annotations: read,
      inputSchema: shape,
    },
    async ({ page, slot, definition }) => {
      try {
        const { current, previewId } = change(page, slot, definition);
        const response = { journal: journalView, trades: tradesView, missed: missedView }[page](
          new Request("http://localhost/"),
          definition,
        );
        const { blocks } = await response.json();
        return reply({
          page,
          slot,
          previous: current.title,
          definition,
          sample: blocks[0],
          scope: "All entries; displayed values follow the page filters.",
          previewId,
        });
      } catch (e) {
        return error(e instanceof Error ? e.message : "Cannot preview this calculation.");
      }
    },
  );
  if (writable)
    server.registerTool(
      "replace_summary_block",
      {
        description:
          "Apply a previously shown preview to exactly one slot. Pass the same definition and previewId; a changed slot requires a new preview. Reload the page to see it.",
        annotations: { ...read, readOnlyHint: false, idempotentHint: false },
        inputSchema: { ...shape, previewId: z.string().length(64) },
      },
      ({ page, slot, definition, previewId }) => {
        try {
          if (change(page, slot, definition).previewId !== previewId)
            return error("The slot or formula changed. Preview the replacement again.");
          saveBlock(page, slot, definition);
          return reply({ page, slot, title: definition.title });
        } catch (e) {
          return error(e instanceof Error ? e.message : "Cannot replace this block.");
        }
      },
    );
}
