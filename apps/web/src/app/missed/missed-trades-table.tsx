"use client";

import { Badge } from "@/components/ui/badge";
import { AdaptiveEntryRow } from "@/components/adaptive-entry-row";
import { AdaptiveEntryTable } from "@/components/adaptive-entry-table";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { saveUiPreference, useUiPreferences } from "@/lib/ui-preferences-client";
import { ColumnMenu, ColumnHeading, ColumnDrag } from "@/components/table-columns";
import {
  columnVisibilityFeature,
  createSortedRowModel,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { ReactNode } from "react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { ExpandedMissedTrade } from "./expanded-missed-trade";
import { formatDate, rulesFollowedPercent } from "./format";
import { type Missed, type Playbook } from "./types";
const features = tableFeatures({
  rowSortingFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns,
});
export function MissedTradesTable({
  data,
  books,
  filterQuery,
  expanded,
  setExpanded,
  edit,
  setDeleteTarget,
  setFullscreenId,
  children,
}: {
  data: { trades: Missed[] } | null;
  books: { playbooks: Playbook[] } | null;
  filterQuery: string;
  expanded: string | null;
  setExpanded: (id: string | null) => void;
  edit: (trade?: Missed, focus?: "note" | "snapshot" | null) => void;
  setDeleteTarget: (trade: Missed) => void;
  setFullscreenId: (id: string | null) => void;
  children: ReactNode;
}) {
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const { data: uiPreferences } = useUiPreferences();
  const [columnOrder, setColumnOrder] = useState<string[]>([
    "observedAt",
    "symbol",
    "strategy",
    "outcome",
    "rulesFollowed",
    "tags",
  ]);
  useEffect(() => setPage(0), [filterQuery]);
  useEffect(() => {
    const saved = uiPreferences?.preferences.missedTradesColumnOrder;
    if (Array.isArray(saved)) {
      const ids = ["observedAt", "symbol", "strategy", "outcome", "rulesFollowed", "tags"];
      const valid = saved.filter((id): id is string => typeof id === "string" && ids.includes(id));
      setColumnOrder([...valid, ...ids.filter((id) => !valid.includes(id))]);
    }
  }, [uiPreferences?.preferences.missedTradesColumnOrder]);
  const playbookName = (id: string | null) =>
    books?.playbooks.find((book) => book.id === id)?.name ?? "—";
  const rangeFilteredRows = data?.trades ?? [];
  const columns = useMemo<ColumnDef<typeof features, Missed>[]>(
    () => [
      {
        id: "observedAt",
        accessorKey: "observedAt",
        header: "Date",
        cell: ({ getValue }) => (
          <span className="text-muted-foreground">{formatDate(getValue<string>())}</span>
        ),
      },
      {
        id: "symbol",
        accessorKey: "symbol",
        header: "Symbol",
        cell: ({ getValue }) => <span className="font-medium">{getValue<string>()}</span>,
      },
      {
        id: "strategy",
        accessorFn: (row) => playbookName(row.playbookId),
        header: "Strategy",
        cell: ({ row }) => <span>{playbookName(row.original.playbookId)}</span>,
      },
      {
        id: "outcome",
        accessorKey: "outcomeTag",
        header: "Outcome",
        cell: ({ row }) =>
          row.original.outcome ? (
            <Badge variant="secondary" className="text-[10px]">
              {row.original.outcomeTag}
            </Badge>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        id: "rulesFollowed",
        accessorFn: (row) => rulesFollowedPercent(row) ?? -1,
        enableSorting: true,
        header: "Rules followed",
        cell: ({ row }) => {
          const percent = rulesFollowedPercent(row.original);
          return <span className="tnum">{percent === null ? "—" : `${percent}%`}</span>;
        },
      },
      {
        id: "tags",
        accessorKey: "tags",
        enableSorting: false,
        header: "Tags",
        cell: ({ getValue }) => {
          const tags = getValue<string[]>();
          return tags.length ? (
            <span className="flex max-w-40 flex-wrap gap-1">
              {tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-[10px]">
                  {tag}
                </Badge>
              ))}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          );
        },
      },
    ],
    [books?.playbooks],
  );

  const orderedColumns = useMemo(
    () =>
      columnOrder
        .map((id) => columns.find((column) => column.id === id))
        .filter((column): column is ColumnDef<typeof features, Missed> => Boolean(column)),
    [columnOrder, columns],
  );
  const table = useTable({
    features,
    columns: orderedColumns,
    data: rangeFilteredRows,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "observedAt", desc: true }],
    },
  });
  const sortedRows = table.getRowModel().rows;
  const pageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleRows = sortedRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const expandedIndex = expanded
    ? visibleRows.findIndex((row) => row.original.id === expanded)
    : -1;
  const rowsToRender = visibleRows;
  const visibleColumns = table.getVisibleLeafColumns();
  return (
    <>
      {" "}
      <ColumnMenu
        items={columnOrder.map((id) => {
          const c = table.getAllLeafColumns().find((item) => item.id === id);
          return {
            id,
            label: typeof c?.columnDef.header === "string" ? c.columnDef.header : id,
            visible: c?.getIsVisible() ?? true,
            toggle: () => c?.toggleVisibility(),
          };
        })}
      />
      {children}{" "}
      <Card>
        <div className="relative min-w-0 max-w-full overflow-x-auto">
          <ColumnDrag
            order={columnOrder}
            onOrder={(next) => {
              setColumnOrder(next);
              void saveUiPreference("missedTradesColumnOrder", next);
            }}
          >
            {" "}
            <AdaptiveEntryTable
              className="entry-table w-full min-w-[860px] table-fixed text-sm"
              columns={visibleColumns.map((column) => ({
                id: column.id,
                label:
                  typeof column.columnDef.header === "string" ? column.columnDef.header : column.id,
                onSort: column.getCanSort()
                  ? () => {
                      setPage(0);
                      column.toggleSorting();
                    }
                  : undefined,
              }))}
            >
              <colgroup>
                {visibleColumns.map((column) => (
                  <col
                    key={column.id}
                    style={{ width: `calc((100% - 40px) / ${Math.max(visibleColumns.length, 1)})` }}
                  />
                ))}
                <col style={{ width: "40px" }} />
              </colgroup>
              <thead>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id} className="border-b">
                    {headerGroup.headers.map((header, index) => (
                      <th
                        key={header.id}
                        className="h-9 whitespace-nowrap px-2 text-left text-xs font-medium text-muted-foreground"
                      >
                        {!header.isPlaceholder && (
                          <ColumnHeading
                            id={header.column.id}
                            index={index}
                            label={String(header.column.columnDef.header)}
                            sorted={!!header.column.getIsSorted()}
                            sort={
                              header.column.getCanSort()
                                ? () => {
                                    setPage(0);
                                    header.column.toggleSorting();
                                  }
                                : undefined
                            }
                          />
                        )}
                      </th>
                    ))}
                    <th className="h-9 px-2" />
                  </tr>
                ))}
              </thead>
              <tbody>
                {rowsToRender.map((row, index) => {
                  const trade = row.original;
                  const isExpanded = expanded === trade.id;
                  return (
                    <Fragment key={row.id}>
                      <AdaptiveEntryRow
                        afterExpanded={expandedIndex >= 0 && index > expandedIndex}
                        fields={row.getVisibleCells().map((cell) => ({
                          id: cell.column.id,
                          label:
                            typeof cell.column.columnDef.header === "string"
                              ? cell.column.columnDef.header
                              : cell.column.id,
                          value: <table.FlexRender cell={cell} />,
                          onSort: cell.column.getCanSort()
                            ? () => {
                                setPage(0);
                                cell.column.toggleSorting();
                              }
                            : undefined,
                        }))}
                        expanded={isExpanded}
                        onToggle={() => setExpanded(isExpanded ? null : trade.id)}
                      />
                      <tr
                        className={`desktop-entry-row cursor-pointer border-b transition-colors last:border-0 hover:bg-muted/50 ${expandedIndex >= 0 && index > expandedIndex ? "entry-after-expanded" : ""}`}
                        onClick={() => setExpanded(isExpanded ? null : trade.id)}
                      >
                        {row.getVisibleCells().map((cell) => (
                          <td key={cell.id} className="whitespace-nowrap px-2 py-3 align-middle">
                            <table.FlexRender cell={cell} />
                          </td>
                        ))}
                        <td className="px-2 py-3 text-right align-middle">
                          {isExpanded ? (
                            <ChevronUp className="ml-auto h-4 w-4" />
                          ) : (
                            <ChevronDown className="ml-auto h-4 w-4" />
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="border-b last:border-0">
                          <td
                            colSpan={visibleColumns.length + 1}
                            className="entry-detail bg-background px-4 py-4"
                          >
                            <ExpandedMissedTrade
                              trade={trade}
                              strategyName={playbookName(trade.playbookId)}
                              edit={edit}
                              setDeleteTarget={setDeleteTarget}
                              setFullscreenId={setFullscreenId}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {data && !visibleRows.length && (
                  <tr>
                    <td
                      colSpan={visibleColumns.length + 1}
                      className="py-16 text-center text-sm text-muted-foreground"
                    >
                      No missed trades match the current selection.
                    </td>
                  </tr>
                )}
              </tbody>
            </AdaptiveEntryTable>
          </ColumnDrag>
        </div>
        {sortedRows.length > pageSize && !expanded && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
            <span>
              {currentPage * pageSize + 1}–
              {Math.min((currentPage + 1) * pageSize, sortedRows.length)} of {sortedRows.length}{" "}
              missed trades
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous
              </Button>
              <span>
                Page {currentPage + 1} of {pageCount}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage + 1 === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
