// Waar elke knoop komt te staan. Zuiver rekenwerk, zonder scherm: zelfde gegevens en zelfde vlak geven hetzelfde beeld.
// `boom` leest als een inhoudsopgave rond één publicatie, `kaart` legt verwante publicaties bij elkaar, `tijd` zet ze op een as.
import { forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';
import { GEBIED, type Gebied } from '../shared/gebied.ts';
import type { Knoop, Rand, Samenhang } from '../shared/samenhang.ts';

export type Vorm = 'boom' | 'kaart' | 'ringen' | 'tijd';
export interface Plek { x: number; y: number; b: number; h: number }
export interface Opmaak { plek: Map<string, Plek>; /** Alleen bij `tijd`: de jaren op de as. */ as?: { jaar: number; x: number }[]; /** Alleen bij `tijd`: waar de publicaties staan. */ strook?: { y1: number; y2: number } }

const tekst = (t: string, per: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(t.length * per)));
/** De maat van een knoop in pixels bij 100%. Moet gelijk lopen met de vormgeving in graaf.tsx. */
export function maat(k: Knoop): { b: number; h: number } {
  switch (k.soort) {
    case 'publicatie': return k.midden ? { b: 190, h: 236 } : { b: 92, h: 86 };
    case 'hoofdstuk': return { b: 186, h: 40 };
    case 'begrip': return { b: tekst(k.naam, 7.3, 40, 190) + 32, h: 28 };
    case 'onderwerp': return { b: tekst(k.naam, 8, 44, 190) + 50, h: 34 };
    case 'auteur': return { b: tekst(k.naam, 7.3, 40, 160) + 52, h: 34 };
    case 'uitspraak': return { b: 214, h: 60 };
    case 'stelling': return { b: 222, h: 102 };
  }
}
const kader = (p: Iterable<Plek>) => { let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity; for (const q of p) { x1 = Math.min(x1, q.x - q.b / 2); x2 = Math.max(x2, q.x + q.b / 2); y1 = Math.min(y1, q.y - q.h / 2); y2 = Math.max(y2, q.y + q.h / 2); } return { x1, y1, b: x2 - x1, h: y2 - y1 }; };
export const passend = (p: Iterable<Plek>, b: number, h: number) => { const k = kader(p); return Math.min(b / k.b, h / k.h); };

/** Schuift overlappende vakken uit elkaar langs de kortste weg. `vast` blijft staan. */
function duw(l: (Plek & { vast?: boolean; vx?: number; vy?: number })[], lucht: number, kracht = 1, alleen?: 'x'): number {
  let n = 0;
  for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const a = l[i], c = l[j], dx = c.x - a.x, dy = c.y - a.y, ox = (a.b + c.b) / 2 + lucht - Math.abs(dx), oy = (a.h + c.h) / 2 + lucht * 0.7 - Math.abs(dy);
    if (ox <= 0 || oy <= 0 || (a.vast && c.vast)) continue;
    n++; const fa = a.vast ? 0 : c.vast ? 1 : 0.5, fc = 1 - fa;
    if (alleen === 'x' || ox < oy) { const s = (dx < 0 ? -1 : 1) * ox * kracht; a.x -= s * fa; c.x += s * fc; } else { const s = (dy < 0 ? -1 : 1) * oy * kracht; a.y -= s * fa; c.y += s * fc; }
  }
  return n;
}

// ---- Boom
/** Vakjes achter elkaar in rijen, niet breder dan `max`. */
function rijen(l: { id: string; b: number; h: number }[], max: number, gat = 7): { rij: { id: string; b: number; h: number }[]; b: number; h: number }[] {
  const uit: { rij: typeof l; b: number; h: number }[] = [];
  for (const k of l) { const r = uit.at(-1); if (r && r.b + gat + k.b <= max && r.h === k.h) { r.rij.push(k); r.b += gat + k.b; } else uit.push({ rij: [k], b: k.b, h: k.h }); }
  return uit;
}
function boom(d: Samenhang, B: number, H: number): Opmaak {
  const per = new Map(d.knopen.map(k => [k.id, k])), m = d.knopen.find(k => k.midden)!, M = maat(m), kind = new Map<string, string[]>(), ouder = new Map<string, string>([[m.id, m.id]]);
  // Elke knoop krijgt één ouder: de eerste die hem noemt, in leesvolgorde.
  for (let laag = [m.id]; laag.length;) { const v: string[] = []; for (const o of laag) for (const r of d.randen) if (r.van === o && !ouder.has(r.naar)) { ouder.set(r.naar, o); kind.set(o, [...(kind.get(o) ?? []), r.naar]); v.push(r.naar); } laag = v; }
  const van = (o: string, ...s: Knoop['soort'][]) => (kind.get(o) ?? []).map(id => per.get(id)!).filter(k => s.includes(k.soort)), vak = (k: Knoop) => ({ id: k.id, ...maat(k) });
  const hoofd = van(m.id, 'hoofdstuk'), auteurs = van(m.id, 'auteur').map(vak), onder = van(m.id, 'onderwerp').map(vak), los = van(m.id, 'begrip', 'uitspraak', 'stelling');
  const takken = [...hoofd.map(k => ({ k: k as Knoop | null, l: van(k.id, 'begrip', 'uitspraak', 'stelling') })), ...(los.length ? [{ k: null, l: los }] : [])];
  const GAT = 58, zet = (breed: number, twee: boolean): Map<string, Plek> => {
    const p = new Map<string, Plek>(); p.set(m.id, { x: 0, y: 0, ...M });
    const blokken = takken.map(t => { const b = rijen(t.l.filter(k => k.soort === 'begrip').map(vak), breed), z = t.l.filter(k => k.soort !== 'begrip').map(k => ({ id: k.id, ...maat(k), erbij: van(k.id, 'stelling').map(vak) })); const h = b.reduce((n, r) => n + r.h + 6, 0) + z.reduce((n, r) => n + Math.max(r.h, r.erbij.reduce((q, s) => q + s.h + 6, -6)) + 6, 0) - 6; return { t, b, z, h: Math.max(t.k ? 40 : 0, h) }; });
    const kolom = (l: typeof blokken, kant: 1 | -1) => {
      const g = 11, hoog = l.reduce((n, b) => n + b.h + g, -g); let y = -hoog / 2;
      for (const b of l) {
        const mid = y + b.h / 2, x0 = kant * (M.b / 2 + GAT); let x = x0;
        if (b.t.k) { p.set(b.t.k.id, { x: x0 + kant * 93, y: mid, b: 186, h: 40 }); x = x0 + kant * (186 + 34); }
        let yy = y + (b.h - (b.b.reduce((n, r) => n + r.h + 6, 0) + b.z.reduce((n, r) => n + Math.max(r.h, r.erbij.reduce((q, s) => q + s.h + 6, -6)) + 6, 0) - 6)) / 2;
        for (const r of b.b) { let xx = x; for (const k of r.rij) { p.set(k.id, { x: xx + (kant * k.b) / 2, y: yy + r.h / 2, b: k.b, h: k.h }); xx += kant * (k.b + 7); } yy += r.h + 6; }
        for (const z of b.z) { const hz = Math.max(z.h, z.erbij.reduce((q, s) => q + s.h + 6, -6)); p.set(z.id, { x: x + (kant * z.b) / 2, y: yy + hz / 2, b: z.b, h: z.h }); let ys = yy + (hz - z.erbij.reduce((q, s) => q + s.h + 6, -6)) / 2; for (const s of z.erbij) { p.set(s.id, { x: x + kant * (z.b + 34 + s.b / 2), y: ys + s.h / 2, b: s.b, h: s.h }); ys += s.h + 6; } yy += hz + 6; }
        y += b.h + g;
      }
    };
    if (twee) {
      // Links de eerste helft, rechts de tweede, verdeeld naar hoogte zodat beide kanten even lang zijn.
      const som = blokken.reduce((n, b) => n + b.h + 11, 0); let n = 0, i = 0; while (i < blokken.length && n + blokken[i].h / 2 < som / 2) n += blokken[i++].h + 11;
      kolom(blokken.slice(0, i), -1); kolom(blokken.slice(i), 1);
      let y = -M.h / 2 - 26; for (const r of rijen(auteurs, 330).reverse()) { let x = -r.b / 2; for (const k of r.rij) { p.set(k.id, { x: x + k.b / 2, y: y - k.h / 2, b: k.b, h: k.h }); x += k.b + 7; } y -= r.h + 7; }
      y = M.h / 2 + 26; for (const r of rijen(onder, 330)) { let x = -r.b / 2; for (const k of r.rij) { p.set(k.id, { x: x + k.b / 2, y: y + k.h / 2, b: k.b, h: k.h }); x += k.b + 7; } y += r.h + 7; }
    } else {
      kolom(blokken, 1); const l = [...auteurs, ...onder], g = 9, hoog = l.reduce((n, k) => n + k.h + g, -g) + (auteurs.length && onder.length ? 16 : 0); let y = -hoog / 2;
      l.forEach((k, i) => { if (i === auteurs.length && i) y += 16; p.set(k.id, { x: -M.b / 2 - GAT + 14 - k.b / 2, y: y + k.h / 2, b: k.b, h: k.h }); y += k.h + g; });
    }
    // Zijstukken naast de kop in het midden mogen elkaar niet raken.
    const lijst = [...p].map(([id, q]) => Object.assign(q, { vast: id === m.id })); for (let i = 0; i < 60 && duw(lijst, 5); i++);
    return p;
  };
  // Neem de indeling waarin alles het grootst in beeld past.
  let beste: Map<string, Plek> | null = null, z = 0;
  for (const twee of [false, true]) for (const breed of [230, 330, 460, 620]) { const p = zet(breed, twee && takken.length > 1), q = passend(p.values(), B, H); if (q > z * 1.02) { z = q; beste = p; } }
  return { plek: beste! };
}

// ---- Kaart
interface Punt extends Omit<SimulationNodeDatum, 'x' | 'y'>, Plek { id: string; g?: Gebied; vast?: boolean }
/** Het vakgebied waar een knoop bij hoort: het eigen, of dat van de meeste buren. */
export function streken(d: Samenhang): Map<string, Gebied> {
  const g = new Map<string, Gebied>(), buren = new Map<string, string[]>();
  for (const k of d.knopen) if (k.gebied) g.set(k.id, k.gebied);
  for (const r of d.randen) { buren.set(r.van, [...(buren.get(r.van) ?? []), r.naar]); buren.set(r.naar, [...(buren.get(r.naar) ?? []), r.van]); }
  for (const k of d.knopen) if (!k.gebied) { const t = new Map<Gebied, number>(); for (const b of buren.get(k.id) ?? []) { const x = d.knopen.find(y => y.id === b)?.gebied; if (x) t.set(x, (t.get(x) ?? 0) + 1); } const top = [...t].sort((a, b) => b[1] - a[1])[0]; if (top) g.set(k.id, top[0]); }
  return g;
}
function kaart(d: Samenhang, B: number, H: number): Opmaak {
  const g = streken(d), tel = new Map<Gebied, number>(); for (const k of d.knopen) { const x = g.get(k.id); if (x && k.soort === 'publicatie') tel.set(x, (tel.get(x) ?? 0) + 1); }
  const verh = Math.max(0.55, Math.min(2.4, B / H)), opp = d.knopen.reduce((n, k) => { const m = maat(k); return n + (m.b + 22) * (m.h + 20); }, 0) * 1.75, R = Math.sqrt(opp / verh) / 2, volg = [...tel].sort((a, b) => b[1] - a[1]).map(([x]) => x);
  // De grootste streek ligt in het midden, de rest er in een kring omheen.
  const hart = new Map(volg.map((x, i) => { if (volg.length === 1) return [x, { x: 0, y: 0 }] as const; const t = ((i - (volg.length > 2 ? 1 : 0)) / Math.max(1, volg.length - (volg.length > 2 ? 1 : 0))) * Math.PI * 2 - Math.PI * 0.85, r = volg.length > 2 && i === 0 ? 0 : 0.72; return [x, { x: Math.cos(t) * R * verh * r, y: Math.sin(t) * R * r }] as const; }));
  const l: Punt[] = d.knopen.map((k, i) => { const x = g.get(k.id), c = (x && hart.get(x)) || { x: 0, y: 0 }, t = i * 2.399963, s = 26 * Math.sqrt(i + 1); return { id: k.id, g: x, ...maat(k), x: k.midden ? 0 : c.x + Math.cos(t) * s, y: k.midden ? 0 : c.y + Math.sin(t) * s, ...(k.midden ? { fx: 0, fy: 0, vast: true } : {}) }; });
  const graad = new Map<string, number>(); for (const r of d.randen) for (const x of [r.van, r.naar]) graad.set(x, (graad.get(x) ?? 0) + 1);
  const trek = (as: 'x' | 'y') => (n: Punt) => (n.g ? hart.get(n.g)?.[as] : undefined) ?? 0;
  const sim = forceSimulation(l).stop()
    .force('lijn', forceLink<Punt, { source: string | Punt; target: string | Punt; soort: Rand['soort'] }>(d.randen.map(r => ({ source: r.van, target: r.naar, soort: r.soort }))).id(n => n.id).distance(r => (r.soort === 'steunt' || r.soort === 'weerspreekt' ? 90 : 110)).strength(r => (r.soort === 'gaat-over' ? 0.03 : 0.16) / Math.sqrt(Math.min(graad.get((r.source as Punt).id) ?? 1, graad.get((r.target as Punt).id) ?? 1))))
    .force('af', forceManyBody<Punt>().strength(-190).distanceMax(420)).force('x', forceX<Punt>(trek('x')).strength(0.075 / verh)).force('y', forceY<Punt>(trek('y')).strength(0.075 * Math.min(1.6, verh)));
  for (let i = 0; i < 300; i++) { sim.tick(); duw(l, 12, 0.42); }
  for (let i = 0; i < 260 && duw(l, 12); i++);
  return { plek: rek(new Map(l.map(({ id, x, y, b, h }) => [id, { x, y, b, h }])), B, H) };
}
/** Trekt het beeld uit tot het de verhouding van het vlak heeft; vakken worden niet groter, alleen de ruimte ertussen. */
function rek(p: Map<string, Plek>, B: number, H: number): Map<string, Plek> { const k = kader(p.values()), f = B / H / (k.b / k.h); if (f > 1.04) for (const q of p.values()) q.x *= Math.min(1.9, f); else if (f < 0.96) for (const q of p.values()) q.y /= Math.max(0.55, f); return p; }

// ---- Ringen
function ringen(d: Samenhang, B: number, H: number): Opmaak {
  const m = d.knopen.find(k => k.midden), orde: Record<Knoop['soort'], number> = { stelling: 0, hoofdstuk: 0, publicatie: 1, onderwerp: 2, uitspraak: 2, begrip: 2, auteur: 3 }, verh = Math.max(0.7, Math.min(2, B / H)), hoek = new Map<string, number>(), plek = new Map<string, Plek>();
  const buren = new Map<string, string[]>(); for (const r of d.randen) { buren.set(r.van, [...(buren.get(r.van) ?? []), r.naar]); buren.set(r.naar, [...(buren.get(r.naar) ?? []), r.van]); }
  if (m) plek.set(m.id, { x: 0, y: 0, ...maat(m) });
  let R = m ? 150 : 0; const vol: (Plek & { vast?: boolean })[] = m ? [Object.assign(plek.get(m.id)!, { vast: true })] : [];
  for (const o of [0, 1, 2, 3]) {
    let l = d.knopen.filter(k => k !== m && orde[k.soort] === o); if (!l.length) continue;
    // Een knoop komt te staan waar zijn buren op de binnenste ringen staan; dat scheelt kruisende lijnen.
    const w = (k: Knoop) => { const h = (buren.get(k.id) ?? []).map(b => hoek.get(b)).filter(x => x !== undefined); return h.length ? Math.atan2(h.reduce((n, x) => n + Math.sin(x), 0), h.reduce((n, x) => n + Math.cos(x), 0)) : (l.indexOf(k) / l.length) * Math.PI * 2; };
    l = l.map(k => [k, w(k)] as const).sort((a, b) => a[1] - b[1] || (a[0].id < b[0].id ? -1 : 1)).map(x => x[0]);
    const per = Math.max(1, Math.ceil(l.reduce((n, k) => n + maat(k).b + 26, 0) / (Math.PI * 2 * Math.max(250, R + 130) * Math.sqrt(verh)))), hoog = Math.max(...l.map(k => maat(k).h));
    for (let q = 0; q < per; q++) { const deel = l.filter((_, i) => i % per === q); R += hoog / 2 + 44; const omtrek = deel.reduce((n, k) => n + maat(k).b + 24, 0), r = Math.max(R, omtrek / (Math.PI * 2 * Math.sqrt(verh))); R = r + hoog / 2; let t = -Math.PI; deel.forEach(k => { const s = ((maat(k).b + 24) / omtrek) * Math.PI * 2, a = t + s / 2; t += s; hoek.set(k.id, a); const z = { x: Math.cos(a) * r * verh, y: Math.sin(a) * r, ...maat(k) }; plek.set(k.id, z); vol.push(z); }); }
  }
  for (let i = 0; i < 160 && duw(vol, 10); i++);
  return { plek };
}

// ---- Tijd
function tijd(d: Samenhang, B: number, H: number): Opmaak {
  const pub = d.knopen.filter(k => k.soort === 'publicatie').sort((a, b) => (a.jaar ?? 0) - (b.jaar ?? 0) || (a.id < b.id ? -1 : 1)), jaren = [...new Set(pub.map(k => k.jaar ?? 0))], per = new Map(jaren.map(j => [j, pub.filter(k => (k.jaar ?? 0) === j)]));
  const plek = new Map<string, Plek>(), g = streken(d), maxRij = Math.max(2, Math.min(5, Math.round(Math.sqrt((pub.length * B) / H / 3.4)))), as: { jaar: number; x: number }[] = []; let x = 0, vorig = jaren[0];
  for (const j of jaren) {
    const l = per.get(j)!.sort((a, b) => ((g.get(a.id) ?? '') < (g.get(b.id) ?? '') ? -1 : 1)), kol = Math.ceil(l.length / maxRij); if (j !== jaren[0]) x += Math.min(120, 26 * Math.sqrt(Math.max(0, j - vorig - 1)));
    l.forEach((k, i) => { const c = Math.floor(i / maxRij), n = Math.min(maxRij, l.length - c * maxRij), r = i % maxRij, m = maat(k); plek.set(k.id, { x: x + c * 108 + 54, y: (r - (n - 1) / 2) * 104, ...(k.midden ? { b: 92, h: 86 } : m) }); });
    as.push({ jaar: j, x: x + (kol * 108) / 2 }); x += kol * 108 + 14; vorig = j;
  }
  const h = (maxRij * 104) / 2 + 6, gem = (k: Knoop) => { const b = d.randen.flatMap(r => (r.van === k.id ? [r.naar] : r.naar === k.id ? [r.van] : [])).map(i => plek.get(i)?.x).filter(v => v !== undefined); return b.length ? b.reduce((n, v) => n + v, 0) / b.length : x / 2; };
  // Stellingen boven, begrippen en onderwerpen onder de as, auteurs daaronder. Elke rij schuift alleen opzij.
  const rij = (l: Knoop[], y: number, kant: 1 | -1): number => { const s = l.map(k => ({ k, x: gem(k), ...maat(k) })).sort((a, b) => a.x - b.x), hoog = Math.max(0, ...s.map(q => q.h)), n = Math.max(1, Math.ceil(s.reduce((q, v) => q + v.b + 14, 0) / (x * 1.02))); for (let i = 0; i < n; i++) { const deel = s.filter((_, q) => q % n === i), vak = deel.map(q => ({ x: q.x, y: 0, b: q.b, h: q.h })); for (let t = 0; t < 200 && duw(vak, 10, 1, 'x'); t++); const over = Math.max(0, Math.max(...vak.map(v => v.x + v.b / 2)) - x), onder = Math.max(0, -Math.min(...vak.map(v => v.x - v.b / 2))); vak.forEach((v, q) => plek.set(deel[q].k.id, { ...v, x: v.x - over / 2 + onder / 2, y: y + kant * (i * (hoog + 12) + hoog / 2) })); } return y + kant * n * (hoog + 12); };
  const s = (...z: Knoop['soort'][]) => d.knopen.filter(k => z.includes(k.soort)); if (s('stelling').length) rij(s('stelling'), -h - 26, -1);
  let y = h + 48; if (s('onderwerp').length) y = rij(s('onderwerp'), y, 1) + 10; if (s('begrip').length) y = rij(s('begrip'), y, 1) + 10; if (s('auteur').length) rij(s('auteur'), y, 1);
  return { plek, as, strook: { y1: -h, y2: h } };
}

/** Waar de naam van een vakgebied op de kaart komt: boven de publicaties die er samen liggen. */
export function streeknamen(d: Samenhang, plek: ReadonlyMap<string, Plek>): { g: Gebied; x: number; y: number }[] {
  const per = new Map<Gebied, Plek[]>(); for (const k of d.knopen) { const p = plek.get(k.id); if (k.soort === 'publicatie' && k.gebied && p) per.set(k.gebied, [...(per.get(k.gebied) ?? []), p]); }
  const alle = [...plek.values()];
  const klaar: { g: Gebied; x: number; y: number; hb: number }[] = [];
  // De grootste groep kiest eerst. Is er nergens een vrije plek, dan vervalt de naam: half onder een kaartje is hij niet te lezen.
  for (const [g, l] of [...per].filter(([, l]) => l.length > 1).sort((p, q) => q[1].length - p[1].length)) {
    const hb = GEBIED[g].naam.length * 7.4 + 6, x = l.reduce((n, p) => n + p.x, 0) / l.length, y0 = Math.min(...l.map(p => p.y - p.h / 2)) - 24; let beste = { g, x, y: y0, hb }, min = Infinity;
    for (const dy of [0, -34, 34, -68, 68, -102, 102, 136]) for (const dx of [0, -70, 70, -140, 140, -210, 210]) { const X = x + dx, Y = y0 + dy, n = (alle.filter(p => Math.abs(p.x - X) < p.b / 2 + hb && Math.abs(p.y - Y) < p.h / 2 + 15).length + klaar.filter(k => Math.abs(k.x - X) < k.hb + hb + 12 && Math.abs(k.y - Y) < 30).length) * 100 + Math.abs(dx) / 10 + Math.abs(dy) / 6; if (n < min) { min = n; beste = { g, x: X, y: Y, hb }; } }
    if (min < 100) klaar.push(beste);
  }
  return klaar.map(({ g, x, y }) => ({ g, x, y }));
}

export function maakOp(d: Samenhang, vorm: Vorm, b: number, h: number): Opmaak {
  const m = d.knopen.some(k => k.midden), B = Math.max(280, b), H = Math.max(240, h);
  return vorm === 'boom' && m ? boom(d, B, H) : vorm === 'tijd' ? tijd(d, B, H) : vorm === 'ringen' ? ringen(d, B, H) : kaart(d, B, H);
}

/** Een net van losse vakken met tekst, voor de RDF-weergave. Langere tekst krijgt vanzelf meer plaats. */
export function maakNet(knopen: { id: string; b: number; h: number; midden?: boolean }[], lijnen: { van: string; naar: string }[], b: number, h: number): Opmaak {
  const B = Math.max(280, b), H = Math.max(240, h), verh = Math.max(0.7, Math.min(2.2, B / H)), graad = new Map<string, number>(); for (const l of lijnen) for (const x of [l.van, l.naar]) graad.set(x, (graad.get(x) ?? 0) + 1);
  const l: Punt[] = knopen.map((k, i) => ({ id: k.id, b: k.b, h: k.h, x: k.midden ? 0 : Math.cos(i * 2.399963) * 60 * Math.sqrt(i + 1), y: k.midden ? 0 : Math.sin(i * 2.399963) * 40 * Math.sqrt(i + 1), ...(k.midden ? { fx: 0, fy: 0, vast: true } : {}) }));
  const sim = forceSimulation(l).stop().force('lijn', forceLink<Punt, { source: string | Punt; target: string | Punt }>(lijnen.map(r => ({ source: r.van, target: r.naar }))).id(n => n.id).distance(r => 96 + ((r.source as Punt).b + (r.target as Punt).b) / 4).strength(r => 0.5 / Math.sqrt(Math.min(graad.get((r.source as Punt).id) ?? 1, graad.get((r.target as Punt).id) ?? 1))))
    .force('af', forceManyBody<Punt>().strength(-620).distanceMax(700)).force('x', forceX<Punt>(0).strength(0.05 / verh)).force('y', forceY<Punt>(0).strength(0.05 * verh));
  for (let i = 0; i < 320; i++) { sim.tick(); duw(l, 18, 0.4); }
  for (let i = 0; i < 260 && duw(l, 18); i++);
  return { plek: rek(new Map(l.map(({ id, x, y, b: w, h: v }) => [id, { x, y, b: w, h: v }])), B, H) };
}
