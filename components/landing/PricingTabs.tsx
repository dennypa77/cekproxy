"use client";

import { useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/components/ui";

export interface PricingTab {
  id: string;
  label: string;
  icon: ReactNode;
  details: ReactNode;
  columns: ReactNode;
  rows: ReactNode;
}

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function readHash() {
  return window.location.hash.slice(1);
}

function readServerHash() {
  return "";
}

function selectTab(id: string) {
  if (readHash() === id) return;
  window.history.replaceState(window.history.state, "", "#" + id);
  window.dispatchEvent(new Event("hashchange"));
}

export function PricingTabs({ tabs }: { tabs: PricingTab[] }) {
  const hash = useSyncExternalStore(subscribeToHash, readHash, readServerHash);
  const active = tabs.find((tab) => tab.id === hash) ?? tabs[0];

  function onTabKeyDown(event: KeyboardEvent, index: number) {
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
        next = (index - 1 + tabs.length) % tabs.length;
        break;
      case "ArrowRight":
        next = (index + 1) % tabs.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    selectTab(tabs[next].id);
    document.getElementById(tabs[next].id)?.focus({ preventScroll: true });
  }

  return (
    <div className="mt-8 rounded-2xl border border-line bg-surface shadow-xl shadow-black/20 sm:mt-10 sm:rounded-3xl">
      <div
        role="tablist"
        aria-labelledby="pricing-heading"
        className="grid grid-cols-3 gap-1 rounded-t-2xl border-b border-line bg-paper/60 p-1.5 sm:gap-2 sm:rounded-t-3xl sm:p-2"
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            id={tab.id}
            type="button"
            role="tab"
            aria-selected={tab === active}
            aria-controls={"pricing-panel-" + tab.id}
            tabIndex={tab === active ? 0 : -1}
            onClick={() => selectTab(tab.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
            className={cn(
              "flex min-h-11 scroll-mt-24 cursor-pointer items-center justify-center gap-2 rounded-xl border px-1.5 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-brand sm:min-h-12 sm:text-sm",
              tab === active
                ? "border-brand/50 bg-brand-soft text-ink"
                : "border-transparent text-muted hover:bg-surface-2 hover:text-ink",
            )}
          >
            <span className={cn("hidden sm:block", tab === active && "text-brand")}>{tab.icon}</span>
            {tab.label}
          </button>
        ))}
      </div>

      {tabs.map((tab) => (
        <div
          key={tab.id}
          id={"pricing-panel-" + tab.id}
          role="tabpanel"
          aria-labelledby={tab.id}
          tabIndex={tab === active ? 0 : -1}
          hidden={tab !== active}
          className="rounded-b-2xl focus-visible:outline-2 focus-visible:outline-brand sm:rounded-b-3xl"
        >
          {tab === active && (
            <>
              {tab.details}
              <div className="overflow-x-auto rounded-b-2xl sm:rounded-b-3xl">
                <table aria-labelledby={tab.id} className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-y border-line bg-paper/35 text-[11px] text-muted uppercase sm:text-xs sm:tracking-wide">
                    <tr>{tab.columns}</tr>
                  </thead>
                  {tab.rows}
                </table>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
