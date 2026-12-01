"use client";

import type { CrmTab } from "@/types/database";

export const CRM_TABS: { id: CrmTab; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "weekmeeting", label: "Weekmeeting" },
  { id: "taken", label: "Agenda" },
  { id: "leads", label: "Leads" },
  { id: "bellen", label: "Bellen" },
  { id: "agenda", label: "Agenda" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "offertes", label: "Offertes" },
  { id: "netto", label: "Netto" },
  { id: "instroom", label: "Recruitment" },
  { id: "projecten", label: "Backoffice" },
  { id: "inbox", label: "Inbox" },
  { id: "facturen", label: "Facturen" },
  { id: "uitbetalingen", label: "Uitbetalingen" },
  { id: "purchasing", label: "Purchasing" },
  { id: "eye", label: "Eye" },
  { id: "sales_cockpit", label: "Salesdashboard" },
  { id: "rapportage", label: "Rapportage" },
  { id: "voice_ai", label: "Voice AI" },
  { id: "adviseurs", label: "Adviseurs" },
  { id: "partners", label: "Business" },
  { id: "instellingen", label: "Instellingen" },
];

/** Desktop tab-balk (verborgen op telefoon — daar hamburger) */
export function TabNav({
  active,
  onChange,
  counts,
  tabs = [],
}: {
  active: CrmTab;
  onChange: (tab: CrmTab) => void;
  counts?: Partial<Record<CrmTab, number>>;
  tabs?: { id: CrmTab; label: string }[];
}) {
  return (
    <nav className="hidden gap-0 border-b border-line px-5 md:flex">
      {tabs.map((tab) => {
        const isActive = active === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={[
              "relative shrink-0 px-4 py-3 text-sm font-medium transition-colors",
              isActive
                ? "text-green-deeper"
                : "text-muted hover:text-ink",
            ].join(" ")}
          >
            <span className="font-display tracking-tight">{tab.label}</span>
            {typeof counts?.[tab.id] === "number" && (
              <span
                className={[
                  "ml-2 inline-flex min-w-[1.25rem] items-center justify-center px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                  isActive
                    ? "bg-green text-white"
                    : "bg-[#eef1ef] text-muted",
                ].join(" ")}
              >
                {counts[tab.id]}
              </span>
            )}
            {isActive && (
              <span className="absolute inset-x-0 -bottom-px h-0.5 bg-green" />
            )}
          </button>
        );
      })}
    </nav>
  );
}
