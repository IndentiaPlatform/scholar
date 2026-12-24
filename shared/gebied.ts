// Het vakgebied van een publicatie: een grove indeling voor kleur, omslag en filter. Regelwerk op de vaste begrippen, geen taalmodel.
export type Gebied = 'zee' | 'lucht' | 'ruimte' | 'energie' | 'materiaal' | 'digitaal' | 'milieu' | 'mens' | 'defensie' | 'overig';
export const GEBIED: Record<Gebied, { naam: string; wat: string }> = {
  zee: { naam: 'Schepen en zee', wat: 'schip, golven, schroef, offshore' }, lucht: { naam: 'Luchtvaart', wat: 'vliegtuig, luchthaven, drone' }, ruimte: { naam: 'Ruimtevaart', wat: 'satelliet, aardobservatie' },
  energie: { naam: 'Energie', wat: 'brandstof, wind, waterstof' }, materiaal: { naam: 'Materialen en bouw', wat: 'composiet, vermoeiing' }, digitaal: { naam: 'Digitaal en sensoren', wat: 'AI, radar, simulator' },
  milieu: { naam: 'Klimaat en milieu', wat: 'uitstoot, geluid' }, mens: { naam: 'Mens en veiligheid', wat: 'gezondheid, werk, gedrag' }, defensie: { naam: 'Defensie', wat: 'krijgsmacht, inzet' }, overig: { naam: 'Overig', wat: 'publicaties zonder een begrip uit de vaste lijst' },
};
export const GEBIEDEN = Object.keys(GEBIED) as Gebied[];
const LEDEN: Record<Exclude<Gebied, 'overig'>, string> = {
  zee: 'schip offshore zeegang scheepsschroef voortstuwing weerstand manoeuvreren cavitatie zog scheepvaart scheepsromp hydrodynamica binnenvaart windvoortstuwing aanvaring scheepvaartveiligheid autonoom-varen onderwatergeluid',
  lucht: 'vliegtuig luchtvaart luchtverkeersleiding vliegveiligheid helikopter luchthaven aerodynamica windtunnel drone elektrisch-vliegen waterstofvliegtuig duurzame-kerosine',
  ruimte: 'ruimtevaart satelliet aardobservatie',
  energie: 'energie brandstof brandstofverbruik waterstof windturbine windpark windenergie duurzame-energie energietransitie batterij duurzame-brandstof zonne-energie elektrolyse co2-opslag kernenergie warmtenet geothermie energieopslag elektriciteitsnet',
  materiaal: 'materialen composiet vermoeiing plastic bouw',
  digitaal: 'digitalisering kunstmatige-intelligentie sensoren radar simulator quantumcomputer generatieve-ai cryptografie digitale-soevereiniteit cyberveiligheid ontologie autonome-systemen desinformatie',
  milieu: 'klimaat milieu uitstoot broeikasgas geluid geluidhinder klimaatneutraal stikstof luchtkwaliteit fijnstof circulaire-economie',
  mens: 'menselijke-factoren gezondheid arbeid veiligheid infectie wegverkeer', defensie: 'defensie',
};
const VAN = new Map(Object.entries(LEDEN).flatMap(([g, l]) => l.split(' ').map(b => [b, g as Gebied] as const)));
/** Een middel zegt minder dan een doel: ook een scheepsmast staat in een windtunnel. */
const MIDDEL = new Set(['windtunnel', 'aerodynamica', 'drone', 'simulator', 'sensoren']);
export const gebiedVanBegrip = (b: string): Gebied => VAN.get(b) ?? 'overig';
/** Het gebied met het meeste gewicht. Een zeldzaam begrip zegt meer dan "veiligheid"; zonder begrip telt waar het instituut over gaat. */
export function gebiedVan(w: { instituut: string; begrippen?: readonly string[] }, zeldzaam: (begrip: string) => number): Gebied {
  const s = new Map<Gebied, number>([[w.instituut === 'MARIN' ? 'zee' : w.instituut === 'NLR' ? 'lucht' : 'overig', 0.5]]);
  for (const b of w.begrippen ?? []) { const g = gebiedVanBegrip(b); if (g !== 'overig') s.set(g, (s.get(g) ?? 0) + zeldzaam(b) * (MIDDEL.has(b) ? 0.5 : 1)); }
  return [...s].sort((a, b) => b[1] - a[1])[0][0];
}
/** Zoals een lezer een publicatie noemt: de eerste auteur en het jaar. */
export const kortLabel = (w: { auteurs?: readonly string[]; instituut: string; jaar: number }): string => `${w.auteurs?.[0]?.split(',')[0].trim() || w.instituut} ${w.jaar}`;
