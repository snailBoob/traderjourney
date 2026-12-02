"use client";

import { forwardRef, useId, useRef, useState } from "react";
import { CustomizeOptions, focusOption } from "./customize-options";
import * as Popover from "@radix-ui/react-popover";
import {
  Activity,
  ArrowUpDown,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  ChartLine,
  ChevronDown,
  Clock3,
  Flame,
  Gauge,
  Percent,
  RotateCcw,
  Scale,
  Search,
  SearchX,
  Settings2,
  Target,
  Timer,
  TrendingDown,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface CardOption {
  id: string;
  label: string;
}

interface DashboardCustomizerProps {
  title?: string;
  widgets: CardOption[];
  hidden: string[];
  open: boolean;
  onOpenChange(open: boolean): void;
  onVisibilityChange(id: string, visible: boolean): void;
  onShowAll(): void;
  onRestore(): void;
}

// Decorative only: a new card remains available even without a dedicated icon.
const cardIcons: Record<string, LucideIcon> = {
  "Net P&L": Wallet,
  "Trade win %": Percent,
  "Profit factor": Scale,
  "Day win %": CalendarCheck,
  "Avg win / loss": ArrowUpDown,
  "Edge Score": Gauge,
  "Cumulative P&L": ChartLine,
  "Daily P&L": ChartColumn,
  Calendar: CalendarDays,
  Activity,
  "Max drawdown": TrendingDown,
  Streaks: Flame,
  "Expectancy / trade": Target,
  "Avg duration": Timer,
  "Best / worst day": CalendarCheck,
  "Trade time performance": Clock3,
};

export function DashboardCustomizer(props: DashboardCustomizerProps) {
  return (
    <Popover.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Popover.Trigger asChild>
        <Button type="button" variant="outline" size="sm" className="dashboard-customize-trigger">
          <Settings2 />
          Customize
          <ChevronDown className="dashboard-customize-chevron" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <CustomizerPanel {...props} />
      </Popover.Portal>
    </Popover.Root>
  );
}

const CustomizerPanel = forwardRef<HTMLDivElement, DashboardCustomizerProps>(
  function CustomizerPanel(
    { title, widgets, hidden, onVisibilityChange, onShowAll, onRestore },
    forwardedRef,
  ) {
    const titleId = useId();
    const [query, setQuery] = useState("");
    const searchRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const matches = widgets.filter((widget) =>
      widget.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    );

    return (
      <Popover.Content
        ref={forwardedRef}
        align="end"
        sideOffset={10}
        collisionPadding={12}
        className="dashboard-customize-panel"
        aria-labelledby={titleId}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          searchRef.current?.focus({ preventScroll: true });
        }}
        onInteractOutside={(event) => {
          // Keep the existing move arrows usable while this non-modal panel is open.
          if (
            event.target instanceof Element &&
            event.target.closest("[data-dashboard-move-controls]")
          )
            event.preventDefault();
        }}
      >
        <div className="dashboard-customize-heading">
          <h2 id={titleId}>{title}</h2>
          <span className="dashboard-customize-count">
            {widgets.length - hidden.length} of {widgets.length} visible
          </span>
          <Popover.Close asChild>
            <button
              type="button"
              className="dashboard-customize-icon-button"
              aria-label="Close customization"
            >
              <X size={14} />
            </button>
          </Popover.Close>
        </div>
        <div className="dashboard-customize-search">
          <Search size={15} aria-hidden="true" />
          <input
            ref={searchRef}
            type="text"
            aria-label="Find dashboard cards"
            placeholder="Find a card…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                focusOption(listRef.current, event.key === "ArrowDown" ? 0 : -1);
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="dashboard-customize-icon-button"
              aria-label="Clear card search"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
        <CustomizeOptions
          listRef={listRef}
          query={query}
          options={matches.map((widget) => {
            const visible = !hidden.includes(widget.id);
            const Icon = cardIcons[widget.label] ?? Gauge;
            return {
              ...widget,
              visible,
              accessibleLabel: `Show ${widget.label}`,
              icon: <Icon size={15} strokeWidth={1.7} />,
              toggle: () => onVisibilityChange(widget.id, !visible),
            };
          })}
        >
          {matches.length === 0 && (
            <div className="dashboard-customize-empty">
              <SearchX size={22} aria-hidden="true" />
              <p>No matching cards</p>
              <button type="button" onClick={() => setQuery("")}>
                Clear search
              </button>
            </div>
          )}
        </CustomizeOptions>
        <div className="dashboard-customize-footer">
          <button type="button" onClick={onRestore} aria-label="Restore default layout">
            <RotateCcw size={13} aria-hidden="true" />
            Reset layout
          </button>
          <button type="button" onClick={onShowAll} disabled={hidden.length === 0}>
            Show all cards
          </button>
        </div>
        <span role="status" className="sr-only">
          {matches.length} {matches.length === 1 ? "card" : "cards"} found.{" "}
          {widgets.length - hidden.length} of {widgets.length} visible.
        </span>
      </Popover.Content>
    );
  },
);
