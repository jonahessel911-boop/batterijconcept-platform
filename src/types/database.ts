export type LeadStatus =
  | "nieuw"
  | "afspraak"
  | "na_afspraak"
  | "vervolg_fysiek"
  | "vervolg_tel"
  | "vervolg_geen_contact"
  | "offerte_afgewezen"
  | "niet_gekwalificeerd"
  | "geen_interesse"
  | "geen_interesse_al_batterij"
  | "geen_interesse_plugin"
  | "geen_interesse_alleen_info"
  | "geen_interesse_vertrouwt_niet"
  | "geen_contact"
  | "definitief_geen_contact"
  | "deal"
  | "sale_financiering"
  | "sale_eigen_middelen"
  | "deur_niet_open"
  | "afspraak_afgezegd_klant"
  | "huurwoning"
  | "foutief_nummer"
  | "gegevens_niet_overeen";

export type AfspraakSoort =
  | "nieuw"
  | "bel"
  | "warme_bel"
  | "vervolg_fysiek"
  | "vervolg_tel"
  | "vervolg_punt"
  | "warmtefonds_aanvraag";

export type Prioriteit = "laag" | "normaal" | "hoog" | "urgent";
export type OfferteStatus =
  | "concept"
  | "verzonden"
  | "ondertekend"
  | "verlopen"
  | "afgewezen";
export type ProjectStatus =
  | "schouwweek_inplannen"
  | "aanbetaling_verstuurd"
  | "aanbetaling_betaald"
  | "warmtefonds_afspraak_ingepland"
  | "warmtefonds_aangevraagd"
  | "warmtefonds_in_behandeling"
  | "warmtefonds_afgewezen"
  | "warmtefonds_goedgekeurd"
  /** WF: kickoff klaar, schouwweek staat — wacht op Warmtefonds (nog geen echte schouwdag) */
  | "opstarten_voltooid_afwachten_wf"
  /** WF ná aanbod ondertekenen: exacte schouwdag inplannen */
  | "schouw_inplannen"
  | "schouwdag_ingepland"
  | "schouw_voltooid"
  | "restfactuur_verstuurd"
  | "restfactuur_betaald"
  | "materiaal_besteld"
  | "installatie_ingepland"
  | "installatie_voltooid"
  | "vervolginstallatie"
  | "after_sale"
  | "review_gevraagd"
  | "afgerond"
  | "service"
  | "annulering"
  | "hold_sales_actie";

export type Betaalwijze = "warmtefonds" | "eigen_middelen";

/** Leverancierbetaling voor materiaalinkoop (Apex e.d.). */
export type InkoopLeverancierStatus = "geen" | "betaald" | "op_krediet";

export type FactuurStatus =
  | "concept"
  | "verzonden"
  | "betaald"
  | "deels_betaald"
  | "vervallen";

export type ServiceVerzoekStatus = "open" | "afgehandeld";
export type SollicitatieStatus =
  | "nieuw"
  | "geen_contact"
  | "definitief_geen_contact"
  | "geen_interesse"
  | "terugbelafspraak"
  | "diskwalificatie"
  | "gesprek_gepland"
  | "gesprek_gehad"
  | "gesprek_gehad_diskwalificatie"
  | "aangenomen_training_gepland"
  | "aangenomen_actief";

export type RecruitmentRol =
  | "adviseur_sales"
  | "appointment_setter"
  | "installateur"
  | "monteur"
  | "am_maintenance"
  | "bezorger"
  | "overig";

export type RecruitmentVacatureStatus = "open" | "dicht";

export interface RecruitmentVacature {
  id: string;
  titel: string;
  rol: RecruitmentRol | string;
  status: RecruitmentVacatureStatus;
  korte_omschrijving: string | null;
  lander_url: string | null;
  /** Multi-step Werkenbij-formulier (JSON). */
  form?: unknown | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type CrmTab =
  | "today"
  | "taken"
  | "weekmeeting"
  | "leads"
  | "bellen"
  | "agenda"
  | "offertes"
  | "netto"
  | "leaderboard"
  | "sales_manager"
  | "instroom"
  | "projecten"
  | "facturen"
  | "uitbetalingen"
  | "creditfacturen"
  | "inkomend"
  | "inbox"
  | "purchasing"
  | "eye"
  | "finance"
  | "facturen_mailbox"
  | "rapportage"
  | "sales_cockpit"
  | "performance"
  | "stuur"
  | "admin"
  | "ai"
  | "voice_ai"
  | "adviseurs"
  | "partners"
  | "instellingen";

export type AfspraakStatus =
  | "gepland"
  | "bevestigd"
  | "verzet"
  | "geannuleerd"
  | "voltooid";

export type GebruikerRol =
  | "adviseur"
  | "backoffice"
  | "sales_manager"
  | "admin"
  | "installateur"
  | "beller"
  | "warmtefonds"
  | "recruiter";

export interface Adviseur {
  id: string;
  naam: string;
  email: string | null;
  telefoon: string | null;
  /**
   * VOIPZeker DID gekoppeld aan deze medewerker (bijv. 085 800 1645).
   * Inkomend/uitgaand op deze lijn → after-call popup.
   */
  unite_lijn?: string | null;
  /** Unite softphone-extensie (bijv. 0200) voor outbound-match. */
  unite_ext?: string | null;
  actief: boolean;
  /**
   * Volledige CRM-blokkade. Apart van `actief` (niet inplannen).
   * true → popup "Gebruiker geblokkeerd", geen CRM-inhoud.
   */
  geblokkeerd?: boolean | null;
  werktijd_start: string;
  werktijd_eind: string;
  /** Vertrekadres voor reistijd / eerste afspraak van de dag. */
  start_adres?: string | null;
  /**
   * true = ook maandag vanaf start_adres (huis), niet Daltonlaan-ochtendmeeting.
   * Maandag 10:00 is dan standaard open.
   */
  start_vanaf_huis_maandag?: boolean | null;
  /**
   * Eerste werkdag (yyyy-MM-dd). Agenda-slots vóór deze datum worden
   * automatisch afgeblokt bij aanmaken/wijzigen.
   */
  startdatum?: string | null;
  /**
   * Actief in planning: meedoen in bel-systeem / beste slots.
   * Los van `actief` (CRM-login) en `geblokkeerd`.
   * false = niet in het bel-systeem (agenda blijft bestaan).
   */
  bel_planning?: boolean | null;
  /**
   * Geschatte max-rijtijd (minuten) vanaf start_adres voor voorkeursgebied.
   * Default 60. Gebruikt door onderbezettingsbak.
   */
  voorkeur_straal_min?: number | null;
  /**
   * Extra NL-provincies die altijd tot het voorkeursgebied horen.
   */
  voorkeur_extra_provincies?: string[] | null;
  /**
   * Harde lock: alleen planbaar voor leads in deze NL-provincies.
   * Leeg = overal zichtbaar voor planner.
   */
  voorkeur_alleen_provincies?: string[] | null;
  /** CRM-rol */
  rol?: GebruikerRol | null;
  /** Pad in storage-bucket adviseur-fotos */
  profielfoto_path?: string | null;
  /** Commissie over omzet excl. btw (%) — saleskosten in Financial Dashboard */
  commissie_pct?: number | null;
  /** ZZP factuurgegevens */
  bedrijfsnaam?: string | null;
  kvk_nummer?: string | null;
  btw_nummer?: string | null;
  factuur_adres?: string | null;
  factuur_postcode?: string | null;
  factuur_plaats?: string | null;
  /** E-mail voor creditfacturen (Te betalen). Leeg = login-email. */
  factuur_email?: string | null;
  iban?: string | null;
  /** Max bedrag per creditfactuur (excl. btw); null = geen limiet */
  max_factuur_bedrag?: number | null;
  /** Ondertekend samenwerkingscontract */
  contract_storage_path?: string | null;
  contract_bestandsnaam?: string | null;
  contract_uploaded_at?: string | null;
  /** Digitaal ondertekenen ZZP-overeenkomst */
  contract_sign_token?: string | null;
  contract_sign_status?: "concept" | "verzonden" | "ondertekend" | null;
  contract_sign_fields?: Record<string, string | null> | null;
  contract_bc_handtekening?: string | null;
  contract_sent_at?: string | null;
  contract_signed_at?: string | null;
  /** KvK-uittreksel (PDF/afbeelding) */
  kvk_uitreksel_storage_path?: string | null;
  kvk_uitreksel_bestandsnaam?: string | null;
  kvk_uitreksel_uploaded_at?: string | null;
  /** Interne team/HR-notities (CRM Team) */
  interne_notities?: string | null;
}

export type AdviseurCreditFactuurStatus =
  | "concept"
  | "verzonden"
  | "goedgekeurd"
  | "betaald"
  | "geannuleerd";

export interface AdviseurCreditFactuur {
  id: string;
  adviseur_id: string;
  factuur_nummer: string;
  status: AdviseurCreditFactuurStatus;
  week_jaar: number;
  week_nummer: number;
  periode_van: string;
  periode_tot: string;
  aantal_aanbetalingen: number;
  bedrag_ex_btw: number;
  btw_bedrag: number;
  bedrag_inc_btw: number;
  max_bedrag_toegepast?: number | null;
  factuurdatum: string;
  betaald_op: string | null;
  verzonden_op?: string | null;
  goedgekeurd_op?: string | null;
  notities: string | null;
  created_at: string;
  updated_at: string;
  regels?: AdviseurCreditFactuurRegel[];
}

export interface AdviseurCreditFactuurRegel {
  id: string;
  creditfactuur_id: string;
  factuur_id: string;
  lead_id: string | null;
  bedrag: number;
  omschrijving: string | null;
  factuur_nummer?: string | null;
  lead_naam?: string | null;
}

export type AdviseurKostenSoort = "voorschot" | "kosten" | "correctie";
export type AdviseurKostenStatus = "open" | "ingedekt" | "geannuleerd";

/** Voorschot/kosten per medewerker — aftrekbaar op wekelijkse creditfactuur. */
export interface AdviseurKosten {
  id: string;
  adviseur_id: string;
  soort: AdviseurKostenSoort;
  omschrijving: string;
  bedrag_ex_btw: number;
  status: AdviseurKostenStatus;
  kosten_datum: string;
  creditfactuur_id: string | null;
  ingedekt_op: string | null;
  aangemaakt_door: string | null;
  notities: string | null;
  created_at: string;
  updated_at: string;
  adviseur_naam?: string | null;
  factuur_nummer?: string | null;
}

export interface PartnerCreditFactuur {
  id: string;
  partner_id: string;
  factuur_nummer: string;
  status: AdviseurCreditFactuurStatus;
  week_jaar?: number | null;
  week_nummer?: number | null;
  periode_van?: string | null;
  periode_tot?: string | null;
  omschrijving: string | null;
  offerte_nummer?: string | null;
  project_nummer?: string | null;
  bedrag_ex_btw: number;
  btw_bedrag: number;
  bedrag_inc_btw: number;
  factuurdatum: string;
  betaald_op: string | null;
  verzonden_op?: string | null;
  goedgekeurd_op?: string | null;
  notities: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdviseurBeschikbaarheid {
  adviseur_id: string;
  jaar: number;
  week: number;
  beschikbaar: boolean;
  notitie?: string | null;
}

/** Geblokkeerd vast tijdsblok per dag (standaard 10/13/16/19; Marcel 10/12/14/16). */
export interface AdviseurAfblokkering {
  id?: string;
  adviseur_id: string;
  dag: string;
  slot_hour: 10 | 12 | 13 | 14 | 16 | 19;
}

export interface Afspraak {
  id: string;
  lead_id: string;
  adviseur_id: string;
  /**
   * Wie de afspraak heeft ingepland (bel-credit).
   * Los van adviseur_id (= wie het huisbezoek doet / planner in agenda).
   */
  ingepland_door_id?: string | null;
  /**
   * Vaste afboeking bij annuleren. `prio_omplannen` = backoffice PRIO-omplannen
   * (niet in normale annuleringen-bak, niet in setter-KPI).
   */
  annulering_code?: string | null;
  /** Nieuwe afspraak vanuit PRIO omplannen: id van de geannuleerde rij. */
  herpland_van_afspraak_id?: string | null;
  start_at: string;
  end_at: string;
  status: AfspraakStatus;
  soort?: AfspraakSoort;
  titel: string | null;
  notities: string | null;
  partner_aanwezig: boolean | null;
  /** Adviseur meldde bij afboeken dat de partner er niet was. */
  partner_afwezig_gemeld_at?: string | null;
  partner_afwezig_gemeld_door?: string | null;
  /** Boete 3.3: afspraak niet gelopen door nalatigheid adviseur. */
  niet_gelopen_door_adviseur?: boolean | null;
  niet_gelopen_door_adviseur_at?: string | null;
  niet_gelopen_door_adviseur_door?: string | null;
  andere_offertes_gehad: boolean | null;
  manage_token: string | null;
  herinnering_verstuurd: boolean;
  bevestiging_verstuurd: boolean;
  opwarm_verstuurd?: boolean;
  /** null/legacy = v1; intensief/rustig = A/B opvolging */
  opvolging_flow?: "legacy" | "intensief" | "rustig" | null;
  bevestiging_sms_verstuurd?: boolean;
  social_proof_verstuurd?: boolean;
  reminder_48u_verstuurd?: boolean;
  avond_sms_verstuurd?: boolean;
  avond_mail_verstuurd?: boolean;
  /** Eerste bezoek aan agenda-landing */
  agenda_link_opened_at?: string | null;
  /** Eerste agenda-actie (Google/Outlook/ICS) */
  agenda_added_at?: string | null;
  agenda_provider?:
    | "google"
    | "outlook_live"
    | "outlook_office"
    | "ics"
    | null;
  created_at: string;
  updated_at: string;
  leads?: Pick<
    Lead,
    | "naam"
    | "email"
    | "telefoon"
    | "lead_number"
    | "notities"
    | "postcode"
    | "huisnummer"
    | "toevoeging"
    | "straat"
    | "plaats"
    | "status"
  > | null;
  adviseurs?: Pick<Adviseur, "naam" | "email"> | null;
}

/** Audit-log van opvolging mail/SMS */
export interface AfspraakOpvolgingBericht {
  id: string;
  created_at: string;
  afspraak_id: string | null;
  lead_id: string | null;
  opvolging_flow: "legacy" | "intensief" | "rustig" | null;
  step:
    | "bevestiging"
    | "social-proof"
    | "reminder-48u"
    | "avond-vooraf"
    | "opwarm"
    | "herinnering-24u"
    | "test"
    | string;
  channel: "email" | "sms";
  status: "sent" | "failed" | "skipped";
  klant_naam: string | null;
  to_email: string | null;
  to_phone: string | null;
  subject: string | null;
  body_preview: string | null;
  provider: string | null;
  provider_message_id: string | null;
  tag: string | null;
  error: string | null;
}

export interface Lead {
  id: string;
  lead_number: string;
  naam: string;
  email: string | null;
  telefoon: string | null;
  postcode: string | null;
  huisnummer: string | null;
  toevoeging: string | null;
  straat: string | null;
  plaats: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  /** Landing page / lander (webhook attribution). */
  lander: string | null;
  /** Campagnenaam (webhook). */
  campaign_name: string | null;
  /** Advertentienaam (webhook). */
  ad_name: string | null;
  bron: string | null;
  status: LeadStatus;
  prioriteit: Prioriteit;
  notities: string | null;
  terugbellen?: boolean;
  terugbel_notitie?: string | null;
  belpogingen?: number;
  laatst_gebeld_at?: string | null;
  /** Medewerker die het laatst afboekte in Bel (Bel-conversie). */
  laatst_gebeld_door?: string | null;
  /** Eerste belpoging (TTFC); blijft staan na latere pogingen. */
  eerste_gebeld_at?: string | null;
  belpogingen_vandaag?: number;
  adviseur_id: string | null;
  /** Toegewezen beller (CRM-rol beller). */
  beller_id?: string | null;
  /** Soft claim: wie heeft deze lead nu open in de Bel-tab. */
  bel_claimed_by?: string | null;
  bel_claimed_at?: string | null;
  /**
   * Positieve intent uit inkomende e-mail (AI) → vooraan in bellijst.
   * Gezet door inbox-classificatie; blijft tot lead de belbak verlaat.
   */
  mail_positief_at?: string | null;
  mail_positief_samenvatting?: string | null;
  /** Verstuurde funnel-events. Meta: QualifiedLead/Schedule/Purchase. TikTok: tt:QualifiedLead enz. */
  capi_events_sent?: string[] | null;
  meta_fbc?: string | null;
  meta_fbp?: string | null;
  meta_client_ip?: string | null;
  meta_user_agent?: string | null;
  meta_event_source_url?: string | null;
  created_at: string;
  updated_at: string;
  adviseurs?: Pick<Adviseur, "id" | "naam"> | null;
  /** Join: toegewezen beller */
  bellers?: Pick<Adviseur, "id" | "naam"> | null;
}

export type LeadEventSoort =
  | "status"
  | "bel"
  | "afspraak"
  | "terugbel"
  | "notitie"
  | "contact"
  | "email"
  | "offerte"
  | "betaling"
  | "factuur"
  | "inkoop"
  | "installatie"
  | "schouw"
  | "service"
  | "overig";

export interface LeadEvent {
  id: string;
  lead_id: string;
  soort: LeadEventSoort | string;
  titel: string;
  detail: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export type FonioCallStatus =
  | "ringing"
  | "active"
  | "done"
  | "failed"
  | "timed_out";

export interface FonioCall {
  id: string;
  lead_id: string;
  to_number: string | null;
  status: FonioCallStatus;
  started_at: string;
  ended_at: string | null;
  outcome: string | null;
  error: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  sku: string | null;
  naam: string;
  omschrijving: string | null;
  prijs_ex_btw: number;
  btw_percentage: number;
  eenheid: string;
  actief: boolean;
}

export interface OfferteRegel {
  id: string;
  offerte_id: string;
  product_id: string | null;
  omschrijving: string;
  aantal: number;
  prijs_ex_btw: number;
  btw_percentage: number;
  totaal_ex_btw: number;
  sort_order: number;
}

export interface InstallatiePartner {
  id: string;
  naam: string;
  email: string;
  telefoon: string | null;
  actief: boolean;
  portal_token: string;
  created_at: string;
  updated_at: string;
  /** Vertrekadres voor reistijd bij schouw/installatie */
  start_adres?: string | null;
  /** Fallback reistijd-buffer (minuten) als route onbekend */
  reistijd_buffer_min?: number | null;
  /** Bedrijfs- / factuurgegevens */
  bedrijfsnaam?: string | null;
  kvk_nummer?: string | null;
  btw_nummer?: string | null;
  factuur_adres?: string | null;
  factuur_postcode?: string | null;
  factuur_plaats?: string | null;
  /** E-mail voor partner-creditfacturen (Te betalen). Leeg = contact-email. */
  factuur_email?: string | null;
  iban?: string | null;
  /** Ondertekend samenwerkingscontract */
  contract_storage_path?: string | null;
  contract_bestandsnaam?: string | null;
  contract_uploaded_at?: string | null;
  /** KvK-uittreksel */
  kvk_uitreksel_storage_path?: string | null;
  kvk_uitreksel_bestandsnaam?: string | null;
  kvk_uitreksel_uploaded_at?: string | null;
  /** Certificaten (monteur) */
  certificaten_storage_path?: string | null;
  certificaten_bestandsnaam?: string | null;
  certificaten_uploaded_at?: string | null;
  /** Google Calendar OAuth gekoppeld (geen tokens in API) */
  google_connected_email?: string | null;
  google_connected_at?: string | null;
  /** Interne team-notities (CRM Team) */
  interne_notities?: string | null;
}

export interface PartnerAfblokkingen {
  id: string;
  partner_id: string;
  dag: string;
  venster: "ochtend" | "middag";
  /** Monteur; null = partner-breed (legacy) */
  teamgenoot_id?: string | null;
  created_at: string;
}

/** Monteur / teamgenoot onder één installatiepartner */
export interface InstallatiePartnerTeamgenoot {
  id: string;
  partner_id: string;
  naam: string;
  email: string | null;
  telefoon: string | null;
  actief: boolean;
  /** Legacy portal-token (deep link); login gaat via e-mail + wachtwoord. */
  portal_token?: string | null;
  invite_sent_at?: string | null;
  /** beheerder = team+facturen; monteur = alleen agenda */
  rol?: "beheerder" | "monteur" | null;
  kan_schouw?: boolean | null;
  kan_installatie?: boolean | null;
  kan_service?: boolean | null;
  leeftijd?: number | null;
  /** JSON array merknamen, bijv. ["Tesla","BYD"] */
  merken_ervaring?: string[] | null;
  /** JSON array NL-provincies waar monteur inzetbaar is. */
  regios?: string[] | null;
  foto_storage_path?: string | null;
  foto_bestandsnaam?: string | null;
  foto_uploaded_at?: string | null;
  kvk_uitreksel_storage_path?: string | null;
  kvk_uitreksel_bestandsnaam?: string | null;
  kvk_uitreksel_uploaded_at?: string | null;
  certificaten_storage_path?: string | null;
  certificaten_bestandsnaam?: string | null;
  certificaten_uploaded_at?: string | null;
  cv_storage_path?: string | null;
  cv_bestandsnaam?: string | null;
  cv_uploaded_at?: string | null;
  dossier_compleet?: boolean | null;
  created_at: string;
  updated_at: string;
}

/** Installatiekoppel: 2 monteurs + gedeelde beoordeling */
export interface InstallatiePartnerKoppel {
  id: string;
  partner_id: string;
  naam: string;
  monteur_1_id?: string | null;
  monteur_2_id?: string | null;
  beoordeling_sterren?: number | null;
  beoordeling_notitie?: string | null;
  actief?: boolean | null;
  created_at: string;
  updated_at: string;
  monteur_1?: Pick<
    InstallatiePartnerTeamgenoot,
    "id" | "naam" | "email" | "regios" | "actief" | "kan_installatie"
  > | null;
  monteur_2?: Pick<
    InstallatiePartnerTeamgenoot,
    "id" | "naam" | "email" | "regios" | "actief" | "kan_installatie"
  > | null;
}

export interface Offerte {
  id: string;
  lead_id: string;
  offerte_nummer: string;
  status: OfferteStatus;
  titel: string | null;
  intro_tekst: string | null;
  subtotaal_ex_btw: number;
  btw_bedrag: number;
  totaal_inc_btw: number;
  geldig_tot: string | null;
  sign_token: string | null;
  /** Magic-link voor klant track & trace (/track/{token}). */
  track_token?: string | null;
  /** Intro-mail track & trace verstuurd (kickoff). */
  track_mail_verstuurd_at?: string | null;
  /** Laatste bezoek klant aan /track/{token}. */
  track_last_seen_at?: string | null;
  /** Aantal portaalbezoeken. */
  track_view_count?: number | null;
  /** Eerste verzending naar klant (mail). */
  verzonden_op?: string | null;
  ondertekend_naam: string | null;
  ondertekend_handtekening: string | null;
  ondertekend_op: string | null;
  waarden_akkoord: boolean | null;
  signed_pdf_path: string | null;
  financiering_voorbehoud?: boolean | null;
  aanbetaling_modus?: "restant" | "btw" | "handmatig" | "helft" | null;
  aanbetaling_bedrag_inc?: number | null;
  actie_required?: boolean | null;
  backoffice_afgerond_at?: string | null;
  aanbetaling_te_innen_inc?: number | null;
  /** Override commissie-% voor deze order. Null = adviseur. 0 = geen commissie. */
  commissie_pct?: number | null;
  backoffice_notitie?: string | null;
  installateur_notitie?: string | null;
  backoffice_notitie_door?: string | null;
  installateur_notitie_door?: string | null;
  /** Jaarverbruik elektra (kWh) — sale → BO / Frank overstap */
  elektra_verbruik_kwh?: number | null;
  /** Jaarverbruik gas (m³), optioneel */
  gas_verbruik_m3?: number | null;
  /** Jaarlijkse teruglevering (kWh) */
  teruglevering_kwh?: number | null;
  /** vast | variabel | dynamisch */
  energie_contract_type?: "vast" | "variabel" | "dynamisch" | null;
  /** Einddatum vast contract (YYYY-MM-DD) */
  energie_contract_einddatum?: string | null;
  /** frank | next_energy — verplicht bij doorzetten */
  energie_overstap_leverancier?: "frank" | "next_energy" | null;
  installatie_partner_id?: string | null;
  /** Adviseur die de offerte heeft aangemaakt */
  aangemaakt_door_id?: string | null;
  notities: string | null;
  created_at: string;
  updated_at: string;
  // joins
  leads?: (Pick<
    Lead,
    | "naam"
    | "email"
    | "telefoon"
    | "lead_number"
    | "postcode"
    | "huisnummer"
    | "plaats"
    | "straat"
    | "toevoeging"
    | "adviseur_id"
  > & {
    adviseurs?: Pick<Adviseur, "id" | "naam"> | null;
  }) | null;
  offerte_regels?: OfferteRegel[];
  installatie_partners?: Pick<
    InstallatiePartner,
    "id" | "naam" | "email" | "telefoon"
  > | null;
  aangemaakt_door?: Pick<Adviseur, "id" | "naam"> | null;
}

export interface Project {
  id: string;
  lead_id: string;
  offerte_id: string | null;
  project_nummer: string;
  status: ProjectStatus;
  titel: string | null;
  startdatum: string | null;
  opleverdatum: string | null;
  monteur: string | null;
  /** Gekoppelde monteur (teamgenoot) van de installatiepartner. */
  installatie_teamgenoot_id?: string | null;
  /** Koppel dat de installatie uitvoert (niet de schouw). */
  installatie_koppel_id?: string | null;
  /** AlphaESS systeem SIN (15 tekens, start met AL) — via oplevering. */
  systeem_sin?: string | null;
  /** Snapshot opleverformulier (zonder handtekening). */
  oplever_formulier?: {
    datum?: string;
    monteurNaam?: string;
    sin?: string;
    afgevinkt?: string[];
    opmerkingen?: string;
    akkoord?: boolean;
    vervolgNodig?: boolean;
    vervolgActie?: string;
    vervolgServiceVerzoekId?: string;
    vervolgMaterialen?: { id?: string; label: string; aantal: number }[];
    vervolgAt?: string;
    vervolgMonteurNaam?: string;
    vervolgUren?: number | null;
    vervolgOperationeel?: boolean;
    ingediendOp?: string;
    geschiedenis?: unknown[];
    afspraken?: { at: string; monteurNaam?: string | null }[];
  } | null;
  /** Admin-beoordeling 0–5 sterren voor de monteur op deze klus. */
  monteur_beoordeling_sterren?: number | null;
  /** Interne notitie bij monteur-beoordeling. */
  monteur_beoordeling_notitie?: string | null;
  monteur_beoordeling_op?: string | null;
  monteur_beoordeling_door?: string | null;
  /** CRM: klantvriendelijkheid installateur (zichtbaar voor partner). */
  klantvriendelijkheid_sterren?: number | null;
  klantvriendelijkheid_notitie?: string | null;
  klantvriendelijkheid_op?: string | null;
  klantvriendelijkheid_door?: string | null;
  notities: string | null;
  projectkosten: number;
  /** Warmtefonds of eigen middelen — bepaalt beschikbare statussen. */
  betaalwijze?: Betaalwijze | null;
  /** Laatste wijziging betaalwijze (ISO). */
  betaalwijze_gewijzigd_at?: string | null;
  /** Reden van laatste betaalwijze-wijziging. */
  betaalwijze_reden?: string | null;
  schouw_at?: string | null;
  /** ISO-weekjaar van de schouw (exacte dag/tijd volgt later). */
  schouw_jaar?: number | null;
  /** ISO-weeknummer 1–53. */
  schouw_week?: number | null;
  schouw_notities?: string | null;
  installatie_partner_id?: string | null;
  installatie_teamgenoot?: Pick<
    InstallatiePartnerTeamgenoot,
    "id" | "naam" | "telefoon" | "email"
  > | null;
  schouw_mail_klant_verstuurd?: boolean;
  schouw_mail_partner_verstuurd?: boolean;
  installatie_at?: string | null;
  /** Moment waarop installatie uitgevoerd / status installatie_voltooid (netto sale). */
  installatie_voltooid_at?: string | null;
  installatie_notities?: string | null;
  installatie_mail_klant_verstuurd?: boolean;
  installatie_mail_partner_verstuurd?: boolean;
  /** Geplande service-afspraak (na oplevering / serviceverzoek). */
  service_at?: string | null;
  service_notities?: string | null;
  /** Monteur met kan_service voor de service-afspraak. */
  service_teamgenoot_id?: string | null;
  /** Geplande overstap-afspraak (klantportaal of BO). */
  overstap_afspraak_at?: string | null;
  schouw_herinnering_verstuurd?: boolean;
  installatie_herinnering_verstuurd?: boolean;
  aanbetaling_te_innen_inc?: number | null;
  backoffice_notitie?: string | null;
  installateur_notitie?: string | null;
  backoffice_notitie_door?: string | null;
  installateur_notitie_door?: string | null;
  /** Jaarverbruik elektra (kWh) — voor Frank Energie-overstap */
  elektra_verbruik_kwh?: number | null;
  /** Jaarverbruik gas (m³), optioneel */
  gas_verbruik_m3?: number | null;
  /** Jaarlijkse teruglevering (kWh) */
  teruglevering_kwh?: number | null;
  energie_contract_type?: "vast" | "variabel" | "dynamisch" | null;
  energie_contract_einddatum?: string | null;
  /** frank | next_energy */
  energie_overstap_leverancier?: "frank" | "next_energy" | null;
  backoffice_afgerond_at?: string | null;
  /** Afdeling verantwoordelijk (Backoffice, Planning, Installatie, …). */
  afdeling?: string | null;
  /** Medewerker verantwoordelijk voor dit project. */
  verantwoordelijke_id?: string | null;
  /** Backoffice heeft klant gebeld voor schouw (+ aanbetaling). */
  bel_schouw_aanbetaling_at?: string | null;
  /** Backoffice heeft met financieringsman geschakeld (Warmtefonds). */
  financiering_geschakeld_at?: string | null;
  /** Moment waarop de Warmtefonds-aanvraag is ingediend. */
  warmtefonds_aangevraagd_at?: string | null;
  /**
   * Aparte Warmtefonds-financieringfase (parallel aan status).
   * Alleen relevant bij voorbehoud Warmtefonds.
   */
  /** Moment van de laatste financiering_status-wijziging. */
  financiering_status_at?: string | null;
  financiering_status?:
    | "doorgestuurd_naar_edwin"
    | "documenten_aanleveren"
    | "contact_verstuurd"
    | "in_behandeling"
    | "aanbod_ondertekenen"
    | "declaratie_indienen"
    | "wacht_op_betaling"
    | "uitbetaald"
    | "afgewezen"
    | "afspraak_ingepland"
    | "aanvraag_gedaan"
    | "aanvraag_goedgekeurd"
    | null;
  /** Interne datum/tijd Warmtefonds-afspraak (geen mail). */
  warmtefonds_afspraak_at?: string | null;
  /** Moment waarop de Warmtefonds-declaratie is uitbetaald. */
  warmtefonds_uitbetaald_at?: string | null;
  /** Aantal contactpogingen vanuit WF-portaal (Contact-knop). */
  warmtefonds_contact_pogingen?: number | null;
  /** Afleveradres voor materiaalinkoop. */
  leveradres?: string | null;
  /**
   * Inkoopstatus per checklist-key.
   * Waarden: true/"besteld" | "geleverd" | false/"te_kopen".
   */
  materiaal_checks?: Record<string, boolean | string> | null;
  /** Verwachte leverdatum besteld materiaal (Planbord: oranje LEVERING). */
  materiaal_leverdatum?: string | null;
  /**
   * Of de inkoop bij de leverancier al is betaald of op krediet/factuur staat.
   * `geen` = nog niet besteld / n.v.t.
   */
  inkoop_leverancier_status?: InkoopLeverancierStatus | null;
  /** Moment waarop leverancier is betaald. */
  inkoop_leverancier_betaald_op?: string | null;
  /** Moment waarop BTW-teruggave is aangevraagd. */
  btw_terugvragen_aangevraagd_at?: string | null;
  /** Overstap naar dynamische energieleverancier aangevraagd. */
  overstap_dynamische_leverancier_at?: string | null;
  /** Review-verzoek verstuurd. */
  review_gevraagd_at?: string | null;
  /** Aangetekende brief (WF-medewerking / annuleringskosten) afgehandeld. */
  aangetekende_brief_verstuurd_at?: string | null;
  /**
   * Opvolging na keuze-mail (dag 6): installatie doorzetten of
   * annuleringsfactuur verstuurd / gecontroleerd.
   */
  annulering_keuze_gecontroleerd_at?: string | null;
  /**
   * Uiterlijk moment waarop sales HOLD moet afhandelen.
   * Na verlopen → BO-actie HOLD sales verlopen.
   */
  hold_sales_deadline_at?: string | null;
  created_at: string;
  updated_at: string;
  leads?: (Pick<
    Lead,
    | "naam"
    | "email"
    | "telefoon"
    | "lead_number"
    | "notities"
    | "postcode"
    | "huisnummer"
    | "toevoeging"
    | "straat"
    | "plaats"
    | "adviseur_id"
    | "status"
    | "terugbellen"
    | "terugbel_notitie"
    | "beller_id"
  > & {
    adviseurs?: Pick<Adviseur, "id" | "naam"> | null;
  }) | null;
  installatie_partners?: Pick<
    InstallatiePartner,
    "id" | "naam" | "email" | "telefoon"
  > | null;
  verantwoordelijke?: Pick<Adviseur, "id" | "naam" | "email"> | null;
  offertes?: Pick<
    Offerte,
    | "id"
    | "offerte_nummer"
    | "financiering_voorbehoud"
    | "aanbetaling_te_innen_inc"
    | "aanbetaling_modus"
    | "aanbetaling_bedrag_inc"
    | "subtotaal_ex_btw"
    | "btw_bedrag"
    | "totaal_inc_btw"
    | "ondertekend_op"
    | "track_token"
    | "track_mail_verstuurd_at"
    | "track_last_seen_at"
    | "track_view_count"
  > & {
    offerte_regels?: {
      omschrijving?: string | null;
      aantal?: number | null;
      product_id?: string | null;
      producten?: { sku?: string | null; naam?: string | null } | null;
    }[];
  } | null;
}

export interface SollicitatieBestand {
  id: string;
  sollicitatie_id: string;
  storage_path: string;
  bestandsnaam: string | null;
  mime_type: string | null;
  grootte_bytes: number | null;
  created_at: string;
  url?: string | null;
}

/** Meta BANEN-campagne → vacature. */
export interface RecruitmentCampagneKoppeling {
  campaign_id: string;
  campaign_name: string | null;
  vacature_id: string | null;
  updated_at: string;
}

export interface Sollicitatie {
  id: string;
  naam: string;
  email: string | null;
  telefoon: string | null;
  functie: string | null;
  bron: string | null;
  status: SollicitatieStatus;
  notitie: string | null;
  postcode?: string | null;
  huisnummer?: string | null;
  toevoeging?: string | null;
  straat?: string | null;
  plaats?: string | null;
  training_moment_id?: string | null;
  vacature_id?: string | null;
  /** Belpogingen (geen contact) — max 3. */
  belpogingen?: number | null;
  belpogingen_vandaag?: number | null;
  laatst_gebeld_at?: string | null;
  /** Recruitment-terugbel (niet sales/callcenter). */
  terugbel_at?: string | null;
  terugbel_notitie?: string | null;
  /** Meta / UTM attributie (recruitment ads, attributie BANEN). */
  meta_campaign_id?: string | null;
  meta_adset_id?: string | null;
  meta_ad_id?: string | null;
  campaign_name?: string | null;
  adset_name?: string | null;
  ad_name?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  landing_url?: string | null;
  meta_placement?: string | null;
  meta_fbc?: string | null;
  meta_fbp?: string | null;
  raw_payload?: unknown;
  created_at: string;
  updated_at: string;
  sollicitatie_bestanden?: SollicitatieBestand[];
  training_moment?: TrainingMoment | null;
}

export type SollicitatieAfspraakSoort = "fysiek" | "telefonisch";

export interface SollicitatieAfspraak {
  id: string;
  sollicitatie_id: string;
  start_at: string;
  /** Einde gesprek (standaard start + 30 min). */
  end_at?: string | null;
  soort: SollicitatieAfspraakSoort;
  /** Wie het gesprek voert (adviseur). */
  interviewer_id?: string | null;
  /** Adres bij fysiek gesprek (standaard Daltonlaan 500, Utrecht). */
  locatie?: string | null;
  notitie: string | null;
  /** Herinneringsmail ~2 dagen voor start. */
  herinnering_verstuurd?: boolean | null;
  created_at: string;
  updated_at: string;
  sollicitaties?: Pick<
    Sollicitatie,
    "id" | "naam" | "email" | "telefoon" | "functie" | "status"
  > | null;
  interviewer?: Pick<Adviseur, "id" | "naam" | "email"> | null;
  adviseurs?: Pick<Adviseur, "id" | "naam" | "email"> | null;
}

export type SollicitatieTaakStatus = "todo" | "doing" | "done";

export interface SollicitatieTaak {
  id: string;
  sollicitatie_id: string;
  titel: string;
  status: SollicitatieTaakStatus;
  due_at: string;
  notities: string | null;
  created_at: string;
  updated_at: string;
  sollicitaties?: Pick<
    Sollicitatie,
    "id" | "naam" | "email" | "telefoon" | "functie" | "status"
  > | null;
}

export interface TrainingMomentDag {
  id: string;
  training_moment_id: string;
  dag_nummer: number;
  datum: string;
  start_tijd: string;
  eind_tijd: string;
  planning: string;
  created_at: string;
  updated_at: string;
}

export interface TrainingMomentDeelnemer {
  id: string;
  naam: string;
  email: string | null;
  telefoon: string | null;
  functie: string | null;
  status: SollicitatieStatus;
}

export interface TrainingMoment {
  id: string;
  naam: string;
  periode_van: string;
  periode_tot: string;
  adres: string;
  inhoud: string;
  created_at: string;
  updated_at: string;
  dagen?: TrainingMomentDag[];
  /** Sollicitaties gekoppeld via training_moment_id */
  deelnemers?: TrainingMomentDeelnemer[];
  deelnemers_count?: number;
}

export type InkomendeFactuurStatus =
  | "nieuw"
  | "in_behandeling"
  | "geboekt"
  | "afgewezen"
  | "archief";

export interface InkomendeFactuur {
  id: string;
  postmark_message_id: string | null;
  from_email: string | null;
  from_name: string | null;
  to_email: string | null;
  subject: string | null;
  body_text: string | null;
  body_html: string | null;
  received_at: string | null;
  status: InkomendeFactuurStatus;
  leverancier: string | null;
  bedrag_ex_btw: number | null;
  btw_bedrag: number | null;
  bedrag_inc_btw: number | null;
  factuurdatum: string | null;
  project_id: string | null;
  notitie: string | null;
  raw_payload?: unknown;
  created_at: string;
  updated_at: string;
  bestanden?: InkomendeFactuurBestand[];
}

export interface InkomendeFactuurBestand {
  id: string;
  inkomende_factuur_id: string;
  storage_path: string;
  bestandsnaam: string | null;
  mime_type: string | null;
  grootte_bytes: number | null;
  content_id: string | null;
  created_at: string;
  /** Signed URL — alleen in API-responses */
  url?: string | null;
}

export interface ProjectFoto {
  id: string;
  project_id: string;
  storage_path: string;
  bestandsnaam: string | null;
  omschrijving: string | null;
  created_at: string;
  /** Signed URL — alleen in API-responses */
  url?: string | null;
}

export type ProjectTaakStatus = "todo" | "doing" | "done";

export type TaakCategorie =
  | "project"
  | "facturatie"
  | "bellen"
  | "email"
  | "kantoor"
  | "overig";

export interface ProjectTaak {
  id: string;
  project_id: string;
  titel: string;
  status: ProjectTaakStatus;
  afdeling: string;
  /** Handmatige categorie (default project). */
  categorie?: TaakCategorie | null;
  verantwoordelijke_id: string | null;
  due_at: string | null;
  auto_key: string | null;
  notities: string | null;
  /** Adviseur die de actie heeft aangemaakt (Nettoboord → backoffice) */
  aangemaakt_door_id?: string | null;
  completed_notified_at?: string | null;
  created_at: string;
  updated_at: string;
  verantwoordelijke?: Pick<Adviseur, "id" | "naam" | "email"> | null;
  aangemaakt_door?: Pick<Adviseur, "id" | "naam" | "email"> | null;
  projecten?: Pick<
    Project,
    "id" | "project_nummer" | "titel" | "status" | "lead_id"
  > & {
    leads?: Pick<Lead, "naam" | "plaats" | "telefoon"> | null;
  } | null;
}

export type BackofficeActieEventSoort =
  | "bel_schouw_aanbetaling"
  | "schakel_financiering"
  | "nabellen_factuur"
  | "herplan_afspraak"
  | "aangetekende_brief"
  | "annulering_keuze_controle"
  | "hold_sales_verlopen"
  | "hold_sales_terug";

export interface BackofficeActieEvent {
  id: string;
  soort: BackofficeActieEventSoort;
  lead_id: string | null;
  project_id: string | null;
  factuur_id: string | null;
  adviseur_id: string | null;
  deadline_at: string | null;
  completed_at: string;
  on_time: boolean | null;
  meta?: Record<string, unknown> | null;
  created_at: string;
  adviseurs?: Pick<Adviseur, "id" | "naam"> | null;
}

export interface ServiceVerzoek {
  id: string;
  project_id: string;
  lead_id: string;
  onderwerp: string;
  omschrijving: string | null;
  klant_email?: string | null;
  status: ServiceVerzoekStatus;
  interne_notitie: string | null;
  afgehandeld_op: string | null;
  created_at: string;
  updated_at: string;
  leads?: Pick<
    Lead,
    | "naam"
    | "lead_number"
    | "telefoon"
    | "email"
    | "straat"
    | "huisnummer"
    | "toevoeging"
    | "postcode"
    | "plaats"
  > | null;
  projecten?: (Pick<
    Project,
    | "id"
    | "project_nummer"
    | "titel"
    | "status"
    | "service_at"
    | "service_notities"
    | "installateur_notitie"
    | "installateur_notitie_door"
    | "installatie_partner_id"
  > & {
    installatie_partners?: { id: string; naam: string } | { id: string; naam: string }[] | null;
  }) | null;
}

export interface Factuur {
  id: string;
  lead_id: string;
  project_id: string | null;
  offerte_id: string | null;
  factuur_nummer: string;
  status: FactuurStatus;
  omschrijving: string | null;
  bedrag_ex_btw: number;
  btw_bedrag: number;
  bedrag_inc_btw: number;
  factuurdatum: string;
  vervaldatum: string | null;
  betaald_op: string | null;
  /**
   * Afgesproken betaaldatum met de klant (bijv. “ik betaal op de 20ste”).
   * Tot die dag telt de factuur niet als verlopen / geen nabellen-actie.
   */
  afgesproken_betaaldatum?: string | null;
  /** Bedankmail betaling verstuurd (max 1× per factuur). */
  betaald_mail_sent_at?: string | null;
  /** bunq Payment id bij auto-match */
  bunq_payment_id?: number | null;
  /** Moneybird sales_invoice.id */
  moneybird_sales_invoice_id?: string | null;
  /** Moneybird contact.id */
  moneybird_contact_id?: string | null;
  /** Moneybird leesbaar factuurnummer (invoice_id) */
  moneybird_invoice_id?: string | null;
  notities: string | null;
  /** Interne notitie (CRM); niet op klant-PDF */
  interne_notitie?: string | null;
  /** Gezet = creditfactuur bij deze oorspronkelijke factuur. */
  credit_van_factuur_id?: string | null;
  created_at: string;
  updated_at: string;
  leads?: Pick<
    Lead,
    "naam" | "email" | "telefoon" | "lead_number" | "adviseur_id"
  > | null;
  offertes?: Pick<Offerte, "id" | "offerte_nummer"> | null;
  /** Join: oorspronkelijke factuur bij credit */
  credit_van?: Pick<Factuur, "id" | "factuur_nummer"> | null;
  /** Creditfacturen die bij deze factuur horen (client-side geladen) */
  credits?: Pick<
    Factuur,
    | "id"
    | "factuur_nummer"
    | "status"
    | "bedrag_inc_btw"
    | "btw_bedrag"
    | "bedrag_ex_btw"
    | "factuurdatum"
    | "omschrijving"
    | "created_at"
  >[];
}

export interface WebhookLeadPayload {
  naam: string;
  email?: string;
  telefoon?: string;
  postcode?: string;
  huisnummer?: string;
  toevoeging?: string;
  /** Straatnaam — alias: `adres` */
  straat?: string;
  adres?: string;
  /** Woonplaats — alias: `woonplaats` */
  plaats?: string;
  woonplaats?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  /** Landing page — aliases: `Lander` */
  lander?: string;
  Lander?: string;
  /** Campagnenaam — aliases: `Campaign_name`, `campaign`, `utm_campaign` */
  campaign_name?: string;
  Campaign_name?: string;
  campaign?: string;
  /** Advertentienaam — aliases: `Ad_name`, `ad`, `utm_content` */
  ad_name?: string;
  Ad_name?: string;
  ad?: string;
  bron?: string;
  /** Vrije tekst / formuliervelden — aliases: `notes`, `opmerkingen`, `bericht`, `message` */
  notities?: string;
  notes?: string;
  opmerkingen?: string;
  bericht?: string;
  message?: string;
  /** Meta click / browser IDs voor Conversions API */
  fbc?: string;
  fbp?: string;
  _fbc?: string;
  _fbp?: string;
  meta_fbc?: string;
  meta_fbp?: string;
  fbclid?: string;
  /** TikTok click id uit de landings-URL (?ttclid=) */
  ttclid?: string;
  /** TikTok browser-cookie (_ttp) */
  ttp?: string;
  _ttp?: string;
  event_source_url?: string;
  page_url?: string;
  landing_url?: string;
}

export const BEDRIJFSWAARDEN = [
  {
    titel: "Eerlijk advies",
    tekst: "We adviseren alleen wat past bij jouw situatie — geen upsell om de upsell.",
  },
  {
    titel: "Juiste batterijkeuze",
    tekst: "Opwekken, opladen, opslaan: we matchen capaciteit en omvormer aan jouw woning.",
  },
  {
    titel: "Gecertificeerde monteurs",
    tekst: "Installatie door gecertificeerde monteurs, netjes afgewerkt en veilig aangesloten.",
  },
  {
    titel: "Gratis advies aan huis",
    tekst: "Eerst kijken, dan kiezen. Onze scan en adviesbezoek zijn vrijblijvend.",
  },
] as const;

export type BezorgRouteStatus = "concept" | "onderweg" | "afgerond";

/** Draft bezorgroute: batterijen afleveren vanaf HQ. */
export interface BezorgRoute {
  id: string;
  datum: string;
  bezorger_naam: string;
  bezorger_sollicitatie_id?: string | null;
  status: BezorgRouteStatus | string;
  created_at: string;
  updated_at: string;
  stops?: BezorgRouteStop[];
}

export interface BezorgRouteStop {
  id: string;
  route_id: string;
  project_id: string;
  volgorde: number;
  adres: string;
  lat?: number | null;
  lng?: number | null;
  handtekening_data_url?: string | null;
  ontvanger_naam?: string | null;
  geleverd_at?: string | null;
  created_at?: string;
  /** Joined / display fields from API */
  project_nummer?: string | null;
  klant_naam?: string | null;
}
