"use client";

import { formatDateTimeNl } from "@/lib/format";
import { opleverExtraWeergave } from "@/lib/oplever-formulier";
import {
  INKOOP_REGEL_STATUS_LABEL,
  serviceInkoopItemKey,
  type InkoopRegelStatus,
} from "@/lib/project-inkoop-checklist";

function inkoopLabel(
  checks: Record<string, boolean | string> | null | undefined,
  id: string
): string | null {
  const raw = checks?.[serviceInkoopItemKey(id)];
  if (typeof raw !== "string") return null;
  if (raw in INKOOP_REGEL_STATUS_LABEL) {
    return INKOOP_REGEL_STATUS_LABEL[raw as InkoopRegelStatus];
  }
  return null;
}

function wanneerLabel(raw: string): string | null {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.trim() || null;
  return formatDateTimeNl(d);
}

/** Restpunt, open opleverpunt of extra materiaal onder het opleverformulier. */
export function OpleverExtraBlok({
  opleverFormulier,
  materiaalChecks,
  className,
}: {
  opleverFormulier: unknown;
  materiaalChecks?: Record<string, boolean | string> | null;
  className?: string;
}) {
  const extra = opleverExtraWeergave(opleverFormulier);
  if (!extra) return null;
  const wanneer = extra.wanneer ? wanneerLabel(extra.wanneer) : null;

  return (
    <div
      className={[
        "border border-[#FDBA74]/70 bg-[#FFF7ED] px-3 py-2.5",
        className || "mt-2",
      ].join(" ")}
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#9A4510]">
        Nog nodig na oplevering
      </p>
      {extra.actie ? (
        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink">
          {extra.actie}
        </p>
      ) : null}
      {extra.uren != null ? (
        <p className="mt-1 text-sm text-ink">
          {extra.uren} uur reserveren
          {extra.operationeel ? " · installatie is operationeel" : ""}
        </p>
      ) : null}
      {extra.ontbrekendePunten.length > 0 ? (
        <ul className="mt-1.5 space-y-0.5 text-sm text-ink">
          {extra.ontbrekendePunten.map((punt) => (
            <li key={punt}>Opleverpunt: {punt}</li>
          ))}
        </ul>
      ) : null}
      {extra.materialen.length > 0 ? (
        <ul className="mt-1.5 space-y-0.5 text-sm text-ink">
          {extra.materialen.map((m) => {
            const status = inkoopLabel(materiaalChecks, m.id);
            return (
              <li key={m.id}>
                {m.aantal}× {m.label}
                {status ? (
                  <span className="text-muted"> · {status}</span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {wanneer ? (
        <p className="mt-1 text-xs text-muted">Service: {wanneer}</p>
      ) : null}
      {extra.opmerking ? (
        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">
          {extra.opmerking}
        </p>
      ) : null}
    </div>
  );
}
