import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSupabaseAdmin } from "@/lib/supabase";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth-session";
import { resolveLiveSession } from "@/lib/auth-require-admin";
import { alleenEigenLeads } from "@/lib/rollen";
import { errMessage } from "@/lib/errors";
import { fetchAllRows } from "@/lib/supabase-fetch-all";

export const runtime = "nodejs";

type OfferteBootstrapRow = {
  id: string;
  lead_id: string;
  aangemaakt_door_id?: string | null;
  leads?: { adviseur_id?: string | null } | null;
};

/**
 * GET /api/crm/bootstrap — alle CRM-data via service role (ingelogde sessie).
 * Voorkomt lege schermen door RLS/anon-key issues in de browser.
 * Adviseurs krijgen alleen eigen leads/afspraken/offertes.
 */
export async function GET() {
  const jar = await cookies();
  const raw = await verifySessionToken(jar.get(COOKIE_NAME)?.value);
  if (!raw) {
    return NextResponse.json({ error: "Niet ingelogd" }, { status: 401 });
  }
  const session = await resolveLiveSession(raw);
  const eigenScope = alleenEigenLeads(session.rol);
  const me = session.adviseurId;

  try {
    const sb = getSupabaseAdmin();
    const afspraakSelectFull =
      "id, start_at, end_at, status, adviseur_id, lead_id, soort, notities, created_at, updated_at, ingepland_door_id, annulering_code, herpland_van_afspraak_id, leads(naam, email, telefoon, lead_number, notities, postcode, huisnummer, toevoeging, straat, plaats, status), adviseurs!adviseur_id(naam, email)";
    const afspraakSelectBasic =
      "id, start_at, end_at, status, adviseur_id, lead_id, soort, notities, created_at, updated_at, ingepland_door_id, leads(naam, email, telefoon, lead_number, notities, postcode, huisnummer, toevoeging, straat, plaats, status), adviseurs!adviseur_id(naam, email)";
    const loadAfspraken = (select: string) =>
      fetchAllRows((from, to) => {
        let q = sb
          .from("afspraken")
          .select(select)
          .order("start_at", { ascending: true })
          .range(from, to);
        if (eigenScope) q = q.eq("adviseur_id", me);
        return q;
      });
    // Parallel met leads/offertes/… — zelfde data, kortere wall-clock.
    const loadAfsprakenSafe = async () => {
      try {
        return await loadAfspraken(afspraakSelectFull);
      } catch {
        return await loadAfspraken(afspraakSelectBasic);
      }
    };
    const [afspraken, leads, offertesRaw, projecten, facturen, sCount] =
      await Promise.all([
        loadAfsprakenSafe(),
        fetchAllRows((from, to) => {
          let q = sb
            .from("leads")
            .select("*")
            .order("created_at", { ascending: false })
            .range(from, to);
          if (eigenScope) q = q.eq("adviseur_id", me);
          return q;
        }),
        fetchAllRows((from, to) =>
          sb
            .from("offertes")
            .select(
              "*, leads(naam, email, lead_number, postcode, huisnummer, plaats, adviseur_id), installatie_partners(id, naam)"
            )
            .order("created_at", { ascending: false })
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          sb
            .from("projecten")
            .select(
              "*, leads(naam, email, telefoon, lead_number, postcode, huisnummer, toevoeging, straat, plaats, status, adviseur_id, adviseurs!adviseur_id(id, naam)), installatie_partners(id, naam), verantwoordelijke:adviseurs!verantwoordelijke_id(id, naam, email), offertes(id, offerte_nummer, financiering_voorbehoud, aanbetaling_te_innen_inc, totaal_inc_btw, ondertekend_op)"
            )
            .order("created_at", { ascending: false })
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          sb
            .from("facturen")
            .select(
              "*, leads(naam, email, telefoon, lead_number), offertes(id, offerte_nummer)"
            )
            .order("created_at", { ascending: false })
            .range(from, to)
        ),
        sb.from("sollicitaties").select("id", { count: "exact", head: true }),
      ]);

    let offertes = offertesRaw as OfferteBootstrapRow[];
    let projectenScoped = projecten as {
      id: string;
      lead_id: string;
      status?: string | null;
      oplever_formulier?: unknown;
      installatie_voltooid_at?: string | null;
      leads?:
        | { adviseur_id?: string | null }
        | { adviseur_id?: string | null }[]
        | null;
    }[];
    let facturenScoped = facturen as { lead_id: string }[];

    const { projectMoetNaarAfterSale } = await import(
      "@/lib/project-na-oplevering"
    );
    const stuckOplever = projectenScoped.filter((p) =>
      projectMoetNaarAfterSale(p)
    );
    if (stuckOplever.length > 0) {
      const now = new Date().toISOString();
      const ids = stuckOplever.map((p) => p.id);
      const { error: opleverErr } = await sb
        .from("projecten")
        .update({ status: "after_sale" })
        .in("id", ids);
      if (!opleverErr) {
        const missingVoltooid = stuckOplever
          .filter((p) => !p.installatie_voltooid_at)
          .map((p) => p.id);
        if (missingVoltooid.length > 0) {
          await sb
            .from("projecten")
            .update({ installatie_voltooid_at: now })
            .in("id", missingVoltooid);
        }
        for (const p of stuckOplever) {
          (p as { status: string }).status = "after_sale";
          if (!p.installatie_voltooid_at) p.installatie_voltooid_at = now;
        }
      }
    }

    if (eigenScope) {
      const myLeadIds = new Set(
        (leads as { id: string }[]).map((l) => l.id)
      );
      // Zelf aangemaakt ÓF lead van deze adviseur (bijv. na overzetten /
      // collega die de offerte schreef).
      offertes = offertes.filter(
        (o) =>
          o.aangemaakt_door_id === me ||
          o.leads?.adviseur_id === me ||
          myLeadIds.has(o.lead_id)
      );
      // Schouw/installatie/service: alleen orders van eigen leads
      projectenScoped = projectenScoped.filter((p) => {
        const lead = Array.isArray(p.leads) ? p.leads[0] : p.leads;
        return lead?.adviseur_id === me || myLeadIds.has(p.lead_id);
      });
      facturenScoped = facturenScoped.filter((f) => myLeadIds.has(f.lead_id));
    }

    return NextResponse.json({
      leads,
      afspraken,
      offertes,
      projecten: projectenScoped,
      facturen: facturenScoped,
      instroomCount: sCount.count || 0,
    });
  } catch (e) {
    return NextResponse.json(
      { error: errMessage(e, "Kon data niet laden") },
      { status: 500 }
    );
  }
}
