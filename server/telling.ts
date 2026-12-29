// Tellingen en netwerken uit het corpus, als tabel. De assistent kiest wat er geteld wordt; de getallen komen hier vandaan.
import type { Cel, Kolom, Tabel } from '../shared/gesprek.ts';
import type { Uitspraak, Werk } from '../shared/types.ts';
import type { Gegevens } from './gegevens.ts';
import { ongeldig } from './http.ts';

export const DIMENSIES = ['jaar', 'decennium', 'instituut', 'soort', 'taal', 'begrip', 'auteur', 'trefwoord', 'volledige-tekst', 'uitspraaksoort', 'stelligheid'] as const;
export type Dimensie = (typeof DIMENSIES)[number];
export const METINGEN = ['aantal', 'verwijzingen', 'paginas'] as const;
export interface TelFilter { vraag?: string; instituut?: string[]; soort?: string[]; begrip?: string[]; auteur?: string; van?: number; tot?: number }
export interface TelVraag { over: 'publicaties' | 'uitspraken'; per: Dimensie[]; meting?: (typeof METINGEN)[number]; filter?: TelFilter; maximaal?: number }
type Nieuw = Omit<Tabel, 'id' | 'titel'>;

const MAX_RIJEN = 2000;
const getal = (d: Dimensie) => d === 'jaar' || d === 'decennium';

export async function selectie(G: Gegevens, f: TelFilter = {}): Promise<Werk[]> {
  let l = G.alle;
  if (f.vraag?.trim()) {
    const ids = new Set<string>();
    for (let p = 1; p <= 60; p++) { const a = await G.zoeker.zoek({ q: f.vraag, pagina: p, perPagina: 100 }); for (const t of a.treffers) ids.add(t.werk.id); if (ids.size >= a.totaal || !a.treffers.length) break; }
    l = l.filter(w => ids.has(w.id));
  }
  const auteur = f.auteur?.trim().toLowerCase();
  return l.filter(w => (!f.instituut?.length || f.instituut.includes(w.instituut)) && (!f.soort?.length || f.soort.includes(w.soort)) && (!f.begrip?.length || f.begrip.some(b => w.begrippen?.includes(b))) &&
    (!auteur || w.auteurs?.some(a => a.toLowerCase().includes(auteur))) && (f.van === undefined || w.jaar >= f.van) && (f.tot === undefined || w.jaar <= f.tot));
}
function waarden(G: Gegevens, d: Dimensie, w: Werk, u?: Uitspraak): Cel[] {
  switch (d) {
    case 'jaar': return [w.jaar];
    case 'decennium': return [Math.floor(w.jaar / 10) * 10];
    case 'instituut': return [w.instituut];
    case 'soort': return [w.soort];
    case 'taal': return [w.taal === 'nl' ? 'Nederlands' : 'Engels'];
    case 'begrip': return ((u ? u.begrippen : w.begrippen) ?? []).map(b => G.begrip.get(b)?.nl ?? b);
    case 'auteur': return w.auteurs ?? [];
    case 'trefwoord': return w.trefwoorden ?? [];
    case 'volledige-tekst': return [w.volledig ? 'gelezen' : 'alleen metadata'];
    case 'uitspraaksoort': return u ? [u.soort] : [];
    case 'stelligheid': return u ? [u.stellig ? 'stellig' : 'met voorbehoud'] : [];
  }
}
export async function tel(G: Gegevens, v: TelVraag): Promise<Nieuw & { werken: number }> {
  const per = [...new Set(v.per)], meting = v.meting ?? 'aantal';
  if (!per.length || per.length > 2) throw ongeldig('Kies een of twee dimensies.');
  if (v.over === 'publicaties' && per.some(d => d === 'uitspraaksoort' || d === 'stelligheid')) throw ongeldig('Uitspraaksoort en stelligheid gelden alleen voor uitspraken.');
  if (v.over === 'uitspraken' && meting !== 'aantal') throw ongeldig('Uitspraken kunt u alleen tellen.');
  const werken = await selectie(G, v.filter), som = new Map<string, { sleutel: Cel[]; n: number }>();
  const voeg = (w: Werk, u?: Uitspraak) => {
    const n = meting === 'aantal' ? 1 : meting === 'paginas' ? w.paginas ?? 0 : G.geciteerdDoor.get(w.id)?.length ?? 0;
    if (!n) return;
    for (const a of waarden(G, per[0], w, u)) for (const b of per[1] ? waarden(G, per[1], w, u) : [null]) {
      const sleutel = per[1] ? [a, b] : [a], k = JSON.stringify(sleutel), x = som.get(k);
      if (x) x.n += n; else som.set(k, { sleutel, n });
    }
  };
  for (const w of werken) if (v.over === 'publicaties') voeg(w); else for (const u of G.uitsprakenVan.get(w.id) ?? []) voeg(w, u);
  // Een jaar zonder publicaties is een nul, geen gat. Alleen aanvullen als de tabel klein blijft.
  const j = per.indexOf('jaar');
  if (j >= 0 && som.size) {
    const x = [...som.values()].map(r => r.sleutel), jaren = x.map(k => k[j] as number), van = Math.min(...jaren), tot = Math.max(...jaren), ander = per[1] ? [...new Set(x.map(k => k[1 - j]))] : [null];
    if (ander.length <= 12) for (let y = van; y <= tot; y++) for (const a of ander) { const sleutel = !per[1] ? [y] : j === 0 ? [y, a] : [a, y], k = JSON.stringify(sleutel); if (!som.has(k)) som.set(k, { sleutel, n: 0 }); }
  }
  let rijen = [...som.values()];
  // Bij een maximum blijven de grootste waarden van de eerste dimensie over, met al hun onderdelen.
  const max = Math.min(v.maximaal ?? MAX_RIJEN, MAX_RIJEN);
  const totaal = new Map<Cel, number>();
  for (const r of rijen) totaal.set(r.sleutel[0], (totaal.get(r.sleutel[0]) ?? 0) + r.n);
  let afgekapt = false;
  if (totaal.size > max) { const blijf = new Set([...totaal].sort((a, b) => b[1] - a[1]).slice(0, max).map(([k]) => k)); rijen = rijen.filter(r => blijf.has(r.sleutel[0])); afgekapt = true; }
  const op = (a: Cel, b: Cel) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'nl'));
  rijen.sort((a, b) => (getal(per[0]) ? op(a.sleutel[0], b.sleutel[0]) : totaal.get(b.sleutel[0])! - totaal.get(a.sleutel[0])! || op(a.sleutel[0], b.sleutel[0])) || (per[1] ? op(a.sleutel[1], b.sleutel[1]) : 0));
  if (rijen.length > MAX_RIJEN) { rijen = rijen.slice(0, MAX_RIJEN); afgekapt = true; }
  const kolommen: Kolom[] = [...per.map((d): Kolom => ({ naam: d, type: getal(d) ? 'getal' : 'tekst' })), { naam: meting, type: 'getal' }];
  return { kolommen, rijen: rijen.map(r => [...r.sleutel, r.n]), afgekapt, herkomst: 'corpus', bron: `Geteld over ${werken.length} publicaties${v.over === 'uitspraken' ? ' met hun uitspraken' : ''}`, werken: werken.length };
}

export const VERBANDEN = ['auteurs', 'begrippen', 'verwijzingen'] as const;
/** Lijnen tussen auteurs die samen schreven, begrippen die samen voorkomen, of publicaties die naar elkaar verwijzen. */
export async function verbanden(G: Gegevens, soort: (typeof VERBANDEN)[number], f: TelFilter = {}, max = 80): Promise<Nieuw & { werken: number }> {
  const werken = await selectie(G, f), n = new Map<string, number>();
  if (soort === 'verwijzingen') {
    const in_ = new Set(werken.map(w => w.id)), kort = (id: string) => { const t = G.werk.get(id)!.titel; return `${t.length > 60 ? `${t.slice(0, 57)}…` : t} (${G.werk.get(id)!.jaar})`; };
    for (const w of werken) for (const v of w.verwijst ?? []) if (in_.has(v) || !Object.values(f).some(x => x !== undefined)) n.set(JSON.stringify([kort(w.id), kort(v)]), 1);
  } else for (const w of werken) {
    const l = [...new Set(soort === 'auteurs' ? w.auteurs ?? [] : (w.begrippen ?? []).map(b => G.begrip.get(b)?.nl ?? b))].sort((a, b) => a.localeCompare(b, 'nl')).slice(0, 25);
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const k = JSON.stringify([l[i], l[j]]); n.set(k, (n.get(k) ?? 0) + 1); }
  }
  const alle = [...n].sort((a, b) => b[1] - a[1]), rijen = alle.slice(0, Math.min(max, 300)).map(([k, a]): Cel[] => [...(JSON.parse(k) as [string, string]), a]);
  return { kolommen: [{ naam: 'van', type: 'tekst' }, { naam: 'naar', type: 'tekst' }, { naam: 'aantal', type: 'getal' }], rijen, afgekapt: alle.length > rijen.length, herkomst: 'corpus', bron: `Verbanden in ${werken.length} publicaties`, werken: werken.length };
}
export const csv = (t: Tabel): string => [t.kolommen.map(k => k.naam), ...t.rijen].map(r => r.map(c => { const s = c === null ? '' : String(c); return /[",;\n\r]|^[=+\-@\t]/.test(s) && typeof c !== 'number' ? `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');

export const BEWERKINGEN = ['som', 'gemiddelde', 'mediaan', 'laagste', 'hoogste', 'aandeel', 'groei', 'cumulatief', 'voortschrijdend'] as const;
export interface BerekenVraag { bewerking: (typeof BEWERKINGEN)[number]; kolom: string; per?: string }
/** Rekenen op een tabel, zodat het model dat niet zelf doet. `per` groepeert: bij aandeel is de groep honderd procent. */
export function bereken(t: Tabel, v: BerekenVraag): Nieuw {
  const plek = (n: string) => { const i = t.kolommen.findIndex(k => k.naam === n); if (i < 0) throw ongeldig(`Kolom "${n}" bestaat niet in ${t.id}. Kies uit: ${t.kolommen.map(k => k.naam).join(', ')}.`); return i; };
  const k = plek(v.kolom), p = v.per ? plek(v.per) : -1, rond = (n: number) => Math.round(n * 1e4) / 1e4;
  if (t.kolommen[k].type !== 'getal') throw ongeldig(`Kolom "${v.kolom}" bevat geen getallen.`);
  const groepen = new Map<Cel, Cel[][]>();
  for (const r of t.rijen) if (typeof r[k] === 'number') { const g = p < 0 ? '' : r[p]; const l = groepen.get(g); if (l) l.push(r); else groepen.set(g, [r]); }
  const basis = { afgekapt: t.afgekapt, herkomst: t.herkomst, bron: `Berekend uit "${t.titel}"` };
  if (v.bewerking === 'aandeel' || v.bewerking === 'groei' || v.bewerking === 'cumulatief' || v.bewerking === 'voortschrijdend') {
    const naam = v.bewerking === 'aandeel' ? `aandeel ${v.kolom} (%)` : `${v.bewerking} ${v.kolom}`, rijen: Cel[][] = [];
    for (const l of groepen.values()) {
      const x = l.map(r => r[k] as number), som = x.reduce((a, b) => a + b, 0);
      let loop = 0;
      l.forEach((r, i) => {
        loop += x[i];
        const n = v.bewerking === 'aandeel' ? (som ? x[i] / som * 100 : null) : v.bewerking === 'groei' ? (i ? x[i] - x[i - 1] : null) : v.bewerking === 'cumulatief' ? loop : i < 2 ? null : (x[i] + x[i - 1] + x[i - 2]) / 3;
        rijen.push([...r, n === null ? null : rond(n)]);
      });
    }
    return { ...basis, kolommen: [...t.kolommen, { naam, type: 'getal' }], rijen };
  }
  const uitkomst = (l: Cel[][]) => {
    const x = l.map(r => r[k] as number).sort((a, b) => a - b), som = x.reduce((a, b) => a + b, 0), m = x.length >> 1;
    return rond(v.bewerking === 'som' ? som : v.bewerking === 'gemiddelde' ? som / x.length : v.bewerking === 'laagste' ? x[0] : v.bewerking === 'hoogste' ? x.at(-1)! : x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2);
  };
  const naam = `${v.bewerking} ${v.kolom}`;
  return {
    ...basis, kolommen: [...(v.per ? [t.kolommen[p]] : []), { naam, type: 'getal' }, { naam: 'aantal rijen', type: 'getal' }],
    rijen: [...groepen].map(([g, l]) => [...(v.per ? [g] : []), uitkomst(l), l.length]),
  };
}
