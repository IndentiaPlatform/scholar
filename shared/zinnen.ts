// Een antwoord in zinnen knippen. De server legt elke zin naast zijn bron; de browser zet met dezelfde regels het merk op zijn plek.
export const LINK = /\[([^\[\]\n]*)\]\(([^)\s]+)\)/g;
export interface Zin { van: number; tot: number; tekst: string; bronnen: string[] }
const AFKORTING = /(?:^|[\s(])(?:p|pp|ca|circa|bijv|bv|nr|vgl|resp|incl|excl|max|min|mln|mld|fig|tab|dr|ir|ing|prof|mr|e\.d|o\.a|d\.w\.z|i\.p\.v|m\.b\.t|t\.o\.v|e\.g|i\.e|et al|vol|no|st|approx|vs)\.$|(?:^|[\s(])\p{Lu}\.$/iu;

/** Knipt een antwoord in zinnen met hun plaats en hun verwijzingen. Koppen doen niet mee, ook niet die van een tabel; een tabelrij telt als één zin. */
export function zinnenIn(antwoord: string): Zin[] {
  const uit: Zin[] = [];
  let plek = 0;
  const regels = antwoord.split('\n');
  for (const [n, regel] of regels.entries()) {
    const begin = plek; plek += regel.length + 1;
    const kop = /^\s*(?:#{1,6}\s|!\[|\|?[\s:|-]+\|?$)/.test(regel), voor = /^\s*(?:(?:[-*•]|\d+[.)])\s+|>\s?)?/.exec(regel)![0].length;
    if (kop || !regel.trim() || (/^\s*\|/.test(regel) && /^\s*\|[\s:|-]+\|\s*$/.test(regels[n + 1] ?? ''))) continue;
    const stukken: [number, number][] = [];
    if (/^\s*\|/.test(regel)) stukken.push([voor, regel.length]);
    else {
      let a = voor;
      for (const m of regel.matchAll(/[.!?]["”’)*]*(?:\]\([^)\s]+\))?["”’)*]*\s+(?=["“‘([*]*[\p{Lu}\d])/gu)) {
        const e = m.index + m[0].trimEnd().length;
        // Niet knippen binnen een link of na een afkorting ("p. 12", "ca. 40").
        const kaal = regel.slice(a, m.index + 1);
        // Een vet kopje aan het begin ("**Risico.** Het…") hoort bij de zin erachter.
        if (AFKORTING.test(kaal) || /^\*\*[^*]+\*\*$/.test(regel.slice(a, e)) || /\[[^\]]*$/.test(regel.slice(a, e)) || kaal.replace(LINK, '$1').trim().length < 12) continue;
        stukken.push([a, e]); a = m.index + m[0].length;
      }
      if (a < regel.length) stukken.push([a, regel.length]);
    }
    for (const [a, e] of stukken) {
      const ruw = regel.slice(a, e), tekst = ruw.replace(LINK, '$1').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim();
      if (/\p{L}{2}/u.test(tekst)) uit.push({ van: begin + a, tot: begin + e, tekst, bronnen: [...new Set([...ruw.matchAll(LINK)].map(m => m[2]!))] });
    }
  }
  return uit;
}
