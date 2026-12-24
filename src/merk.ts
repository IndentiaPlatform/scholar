// Zet in de tekst van een antwoord waar elke zin eindigt en bij welke zin een verwijzing hoort, zodat de weergave er een merkteken en een
// kaart bij kan tonen. De tekst zelf verandert niet: het zijn tekens uit het privégebied van Unicode en een staartje aan het linkdoel.
import type { AntwoordZin } from '../shared/gesprek.ts';
import { LINK, zinnenIn } from '../shared/zinnen.ts';

const eind = (i: number) => `\uE000${i}\uE001`;
/** `[tekst](sleutel~3)`: de sleutel en het nummer van de zin. */
export const ontleedDoel = (doel: string): { sleutel: string; zin?: number } => { const m = /^(.*)~(\d+)$/.exec(doel); return m ? { sleutel: m[1]!, zin: Number(m[2]) } : { sleutel: doel }; };

/** Geeft de verwijzingen in een zin zijn nummer en zet het merk erachter. */
function zet(t: string, van: number, tot: number, i: number): string {
  const deel = t.slice(van, tot).replace(LINK, (_, a: string, d: string) => `[${a}](${d}~${i})`);
  // Een tabelrij moet op een streep eindigen; het merk komt in de laatste cel.
  return t.slice(0, van) + (/\|\s*$/.test(deel) ? deel.replace(/\|\s*$/, `${eind(i)}|`) : deel + eind(i)) + t.slice(tot);
}
/** `origineel` is de tekst waar de posities van de zinnen bij horen. Is `tekst` een vertaling, dan volgt een merk de verwijzingen. */
export function merk(tekst: string, zinnen: readonly AntwoordZin[] | undefined, origineel = tekst): string {
  if (!zinnen?.length) return tekst;
  if (tekst === origineel) {
    let t = tekst;
    for (let i = zinnen.length - 1; i >= 0; i--) t = zet(t, zinnen[i]!.van, zinnen[i]!.tot, i);
    return t;
  }
  // Een vertaling houdt de regels aan. Knipt een regel in evenveel zinnen als het origineel, dan horen ze een voor een bij elkaar.
  const rO = origineel.split('\n'), rT = tekst.split('\n'), nr = new Map(zinnen.map((z, i) => [z.van, i]));
  if (rO.length !== rT.length) return volgLinks(tekst, zinnen.map((_, i) => i), zinnen, origineel);
  let plek = 0;
  return rO.map((o, r) => {
    const begin = plek, t = rT[r]!; plek += o.length + 1;
    const zo = zinnenIn(o), zt = zinnenIn(t), horen = zo.flatMap(z => nr.get(begin + z.van) ?? []);
    if (!horen.length) return t;
    if (zo.length !== zt.length) return volgLinks(t, horen, zinnen, origineel);
    let uit = t;
    for (let j = zt.length - 1; j >= 0; j--) { const i = nr.get(begin + zo[j]!.van); if (i !== undefined) uit = zet(uit, zt[j]!.van, zt[j]!.tot, i); }
    return uit;
  }).join('\n');
}
/** Knipt de vertaling anders, dan volgt een merk zijn verwijzingen; een zin zonder verwijzing krijgt zijn merk aan het eind. */
function volgLinks(tekst: string, horen: readonly number[], zinnen: readonly AntwoordZin[], origineel: string): string {
  const wacht = new Map<string, number[]>(), rest = new Map<number, number>();
  for (const i of horen) for (const m of origineel.slice(zinnen[i]!.van, zinnen[i]!.tot).matchAll(LINK)) { wacht.set(m[2]!, [...(wacht.get(m[2]!) ?? []), i]); rest.set(i, (rest.get(i) ?? 0) + 1); }
  const klaar = new Set<number>(), t = tekst.replace(LINK, (heel, a: string, d: string) => {
    const i = wacht.get(d)?.shift();
    if (i === undefined) return heel;
    const over = rest.get(i)! - 1; rest.set(i, over); if (!over) klaar.add(i);
    return `[${a}](${d}~${i})${over ? '' : eind(i)}`;
  });
  const los = horen.filter(i => !klaar.has(i)).map(eind).join('');
  return /\|\s*$/.test(t) ? t.replace(/\|\s*$/, `${los}|`) : t + los;
}
