"use client";
import { CustomizeOptions } from "./customize-options";
import * as Popover from "@radix-ui/react-popover";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { ArrowUpDown, X } from "lucide-react";
import { useState, type ReactNode } from "react";
export function ColumnMenu({
  items,
  side = "bottom",
}: {
  items: { id: string; label: string; visible: boolean; toggle: () => void }[];
  side?: "top" | "bottom";
}) {
  return (
    <Popover.Portal>
      <Popover.Content
        aria-label="Columns"
        side={side}
        avoidCollisions={side !== "top"}
        align="start"
        sideOffset={4}
        collisionPadding={8}
        className="dashboard-customize-panel"
        style={{ minWidth: "min(16rem, calc(100vw - 24px))" }}
      >
        <div className="dashboard-customize-heading">
          <h2>Columns</h2>
          <span className="dashboard-customize-count">
            {items.filter((item) => item.visible).length} of {items.length} visible
          </span>
          <Popover.Close asChild>
            <button
              type="button"
              className="dashboard-customize-icon-button"
              aria-label="Close columns"
            >
              <X size={14} />
            </button>
          </Popover.Close>
        </div>
        <CustomizeOptions options={items} />
      </Popover.Content>
    </Popover.Portal>
  );
}
export function ColumnDrag({
  children,
  order,
  onOrder,
}: {
  children: ReactNode;
  order: string[];
  onOrder: (order: string[]) => void;
}) {
  const [dragLabel, setDragLabel] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: 300, tolerance: 6 } }),
  );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) => setDragLabel(active.data.current?.label)}
      onDragCancel={() => setDragLabel(null)}
      onDragEnd={({ active, over }) => {
        setDragLabel(null);
        const from = order.indexOf(active.data.current?.id);
        const to = order.indexOf(over?.data.current?.id);
        if (from >= 0 && to >= 0 && from !== to) onOrder(arrayMove(order, from, to));
      }}
    >
      {children}
      <DragOverlay>
        {dragLabel && (
          <div
            data-column-preview
            className="inline-flex cursor-grabbing items-center whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-lg"
          >
            {dragLabel}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
export function ColumnHeading({
  id,
  label,
  mobile,
  index,
  sort,
  sorted,
}: {
  id: string;
  label: string;
  mobile?: boolean;
  index: number;
  sort?: () => void;
  sorted: boolean;
}) {
  const options = {
    id: `${mobile ? "compact" : "wide"}-${id}`,
    data: { id, index, label, mobile },
  };
  const drag = useDraggable(options);
  const drop = useDroppable(options);
  const from = drop.active?.data.current?.index;
  const to = drop.over?.data.current?.index;
  const shifted =
    drop.active?.data.current?.mobile === mobile &&
    ((from < index && index <= to) || (to <= index && index < from));
  const offset = shifted
    ? (from < to ? -1 : 1) * ((drop.active?.rect.current.initial?.width ?? 0) + (mobile ? 8 : 16))
    : 0;
  return (
    <div ref={drop.setNodeRef}>
      <div
        ref={drag.setNodeRef}
        style={{ transform: `translateX(${offset}px)` }}
        className={`flex items-center gap-1 transition-transform duration-150 ease-out ${drag.isDragging ? "opacity-0" : ""}`}
      >
        <button
          type="button"
          ref={drag.setActivatorNodeRef}
          {...drag.listeners}
          title="Hold and drag to reorder"
          className={`touch-none select-none cursor-grab inline-flex items-center ${mobile ? "adaptive-entry-label" : ""}`}
          onClick={sort}
        >
          {label}
        </button>
        {sort && !mobile && (
          <button
            type="button"
            aria-label={`Sort by ${label}`}
            onClick={sort}
            className="inline-flex cursor-default items-center p-0.5"
          >
            <ArrowUpDown className={`size-3 ${sorted ? "text-foreground" : ""}`} />
          </button>
        )}
      </div>
    </div>
  );
}
