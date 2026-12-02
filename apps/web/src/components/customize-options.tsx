"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";

export function focusOption(list: HTMLDivElement | null, index: number) {
  const buttons = list?.querySelectorAll<HTMLButtonElement>('[role="switch"]');
  if (!buttons?.length) return;
  const button = buttons[(index + buttons.length) % buttons.length];
  button?.focus({ preventScroll: true });
  button?.scrollIntoView({ block: "nearest" });
}

export function CustomizeOptions({
  options,
  listRef: externalRef,
  query,
  children,
}: {
  options: {
    id: string;
    label: string;
    visible: boolean;
    toggle: () => void;
    icon?: ReactNode;
    accessibleLabel?: string;
  }[];
  listRef?: RefObject<HTMLDivElement | null>;
  query?: string;
  children?: ReactNode;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const listRef = externalRef ?? ownRef;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  const [highlight, setHighlight] = useState({ top: 4, height: 46, visible: false });
  function spotlight(button: HTMLButtonElement) {
    setHighlight({ top: button.offsetTop, height: button.offsetHeight, visible: true });
  }
  function fadeHighlight() {
    setHighlight((last) => (last.visible ? { ...last, visible: false } : last));
  }
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => setHeight(Math.min(352, list.offsetHeight));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [listRef]);
  useLayoutEffect(() => {
    fadeHighlight();
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [query]);
  return (
    <div
      ref={scrollRef}
      className="dashboard-customize-results"
      style={{ height }}
      onPointerLeave={fadeHighlight}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) fadeHighlight();
      }}
      onKeyDown={(event) => {
        const buttons = Array.from(
          listRef.current?.querySelectorAll<HTMLButtonElement>('[role="switch"]') ?? [],
        );
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        if (index < 0) return;
        const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 }[
          event.key
        ];
        if (next !== undefined) {
          event.preventDefault();
          focusOption(listRef.current, next);
        }
      }}
    >
      <div ref={listRef} className="dashboard-customize-list">
        <div
          aria-hidden="true"
          className="dashboard-customize-highlight"
          style={{
            opacity: highlight.visible ? 1 : 0,
            height: highlight.height,
            transform: `translateY(${highlight.top}px)`,
          }}
        />
        {options.map(({ id, label, visible, toggle, icon, accessibleLabel }, index) => (
          <button
            key={id}
            type="button"
            role="switch"
            aria-checked={visible}
            aria-label={accessibleLabel}
            data-card-toggle={icon ? true : undefined}
            className="dashboard-customize-option"
            style={{ "--option-index": Math.min(index, 7) } as CSSProperties}
            onPointerEnter={(event) => spotlight(event.currentTarget)}
            onFocus={(event) => spotlight(event.currentTarget)}
            onClick={toggle}
          >
            {icon && (
              <span className="dashboard-customize-card-icon" aria-hidden="true">
                {icon}
              </span>
            )}
            <span className="dashboard-customize-label">{label}</span>
            <span aria-hidden="true" className="dashboard-customize-switch">
              <span />
            </span>
          </button>
        ))}
        {children}
      </div>
    </div>
  );
}
