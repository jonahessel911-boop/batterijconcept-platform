const PARTICLES = new Set([
  "van",
  "de",
  "der",
  "den",
  "het",
  "ten",
  "ter",
  "te",
  "op",
  "aan",
]);

/** "Jan de Vries" → "de Vries". Alleen een voornaam → null. */
function achternaamVanNaam(naam: string): string | null {
  const parts = naam.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  let i = parts.length - 1;
  while (i > 0 && PARTICLES.has(parts[i - 1].toLowerCase())) i -= 1;
  if (i <= 0) i = 1;
  return parts.slice(i).join(" ");
}

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const LEAD_AANMELD_SUBJECT =
  "Uw plek is bevestigd - Thuisbatterij zonder eigen investering";

export const LEAD_GEEN_CONTACT_1_SUBJECT =
  "We hebben u zojuist telefonisch geprobeerd te bereiken";

export const LEAD_GEEN_CONTACT_3_SUBJECT =
  "Heeft u nog interesse in een thuisbatterij zonder eigen investering?";

/** Standaardmail direct na een website-aanmelding. */
export function leadAanmeldEmail(opts: { naam: string }) {
  const achternaam = achternaamVanNaam(opts.naam);
  const aanhef = achternaam
    ? `Beste meneer of mevrouw ${esc(achternaam)},`
    : "Beste meneer of mevrouw,";

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${LEAD_AANMELD_SUBJECT}</title>
</head>
<body style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.6; color: #333333; max-width: 600px; margin: 0 auto; padding: 20px;">

<p>${aanhef}</p>

<p>Uw plek is geclaimd. Gefeliciteerd!</p>

<p>De aanvragen voor een thuisbatterij zonder eigen investering vliegen de lucht in. Door stijgende energieprijzen en terugleverkosten verliest u grip op uw eigen stroom. U levert overdag goedkoop terug en koopt ’s avonds duur in.</p>

<p>Er is nu een tijdelijke regeling waardoor u mogelijk kunt starten zonder eigen investering. De beschikbaarheid is per postcode beperkt en loopt hard vol.</p>

<p><strong>Uw plek claimen is pas compleet na het telefoongesprek.</strong> Binnen 24 uur belt een onafhankelijk batterijbedrijf u om te controleren of uw postcode nog in aanmerking komt. Als ze u niet bereiken, gaat de plek naar de volgende aanvrager.</p>

<p>Het gesprek is vrijblijvend. U zit nergens aan vast.</p>

<p><strong>Mijn tip:</strong> Houd de komende 24 uur uw telefoon in de gaten. Ze bellen u telefonisch. Mis dit moment niet.</p>

<p>Met vriendelijke groet,<br>
<strong>Diederik</strong><br>
Energie Bespaar Expert</p>

</body>
</html>`;
}

/** Eerste keer niet opgenomen. */
export function leadGeenContact1Email(opts: { naam: string }) {
  const achternaam = achternaamVanNaam(opts.naam);
  const aanhef = achternaam
    ? `Beste meneer of mevrouw ${esc(achternaam)},`
    : "Beste meneer of mevrouw,";

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${LEAD_GEEN_CONTACT_1_SUBJECT}</title>
</head>
<body style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.6; color: #333333; max-width: 600px; margin: 0 auto; padding: 20px;">

<p>${aanhef}</p>

<p>We hebben u zojuist telefonisch geprobeerd te bereiken voor de controle van uw postcode.</p>

<p>Uw plek voor een thuisbatterij zonder eigen investering is geclaimd, maar is pas compleet na dit gesprek. De regeling loopt hard vol en de beschikbaarheid per postcode is beperkt. Als we u niet kunnen bereiken, gaat de plek naar de volgende aanvrager.</p>

<p>Een onafhankelijk batterijbedrijf belt u om te checken of u nog in aanmerking komt. Het gesprek is vrijblijvend en duurt meestal 10-15 minuten.</p>

<p><strong>Belangrijk:</strong> we proberen de komende dagen opnieuw te bellen. Of reageer op deze mail met een moment waarop we u kunnen bereiken. Mis dit moment niet.</p>

<p>Met vriendelijke groet,<br>
<strong>Diederik</strong><br>
Energie Bespaar Expert</p>

</body>
</html>`;
}

/** Laatste belpoging geen contact. */
export function leadGeenContact3Email(opts: { naam: string }) {
  const achternaam = achternaamVanNaam(opts.naam);
  const aanhef = achternaam
    ? `Beste meneer of mevrouw ${esc(achternaam)},`
    : "Beste meneer of mevrouw,";

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${LEAD_GEEN_CONTACT_3_SUBJECT}</title>
</head>
<body style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; line-height: 1.6; color: #333333; max-width: 600px; margin: 0 auto; padding: 20px;">

<p>${aanhef}</p>

<p>Dit is onze laatste poging om u te bereiken.</p>

<p><strong>Heeft u nog interesse in een thuisbatterij zonder eigen investering?</strong></p>

<p>Uw plek was geclaimd, maar we hebben u meerdere keren telefonisch niet kunnen bereiken. De regeling loopt hard vol en de beschikbaarheid per postcode is beperkt. Als we geen contact krijgen, vervalt uw plek.</p>

<p>Een onafhankelijk batterijbedrijf wil alleen even controleren of uw postcode nog in aanmerking komt. Het gesprek is vrijblijvend.</p>

<p>U kunt ook op deze mail antwoorden met een moment waarop u telefonisch bereikbaar bent. Dan bellen we u dan.</p>

<p>Met vriendelijke groet,<br>
<strong>Diederik</strong><br>
Energie Bespaar Expert</p>

</body>
</html>`;
}
