// Een AI-samenvatting als Markdown, met genummerde bronnen, om te plakken of te bewaren. Ook de nummering van de publicaties op het scherm.
import { apa } from './citeer.ts';
import type { Samenvatting, SamenZin, WerkKort } from './types.ts';

/** De publicaties die meededen, in de volgorde van de nummers op het scherm. */
export const meegenomen = (s: Samenvatting): string[] => s.werken.filter(id => !s.basis.niets.includes(id));
export const paginas = (s: Samenvatting, z: SamenZin): number[] => [...new Set(z.uit.map(n => s.steun[n]!.pagina))].sort((a, b) => a - b);
const waar = (p: number) => (p ? `p. ${p}` : 'samenvatting van de auteurs');

export function samenMarkdown(s: Samenvatting, werken: Record<string, WerkKort>, titel: string, adres?: (werk: string, pagina: number, citaat: string) => string): string {
  const reeks = s.werken.length > 1, mee = meegenomen(s), zin = (z: SamenZin) => `${z.tekst} ${z.uit.map(n => `[${n + 1}]`).join('')}${z.let_op ? ` (Let op: ${z.let_op})` : ''}`;
  const naam = (id: string) => { const w = werken[id]; return w ? `${w.titel} (${w.instituut}, ${w.jaar})` : id; };
  const uit = [`# ${titel}`, '', `Samenvatting door een taalmodel, gemaakt met Scholar op ${new Date(s.op).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' })}. De nummers verwijzen naar de citaten onderaan.${s.let ? ` Gevraagd accent: ${s.let}.` : ''}`, '', s.kort.map(zin).join(' '), ''];
  for (const d of s.delen) uit.push(`## ${d.kop}`, '', ...d.zinnen.map(z => `- ${zin(z)}`), '');
  if (reeks && s.per?.length) uit.push('## Per publicatie', '', ...s.per.map(p => `- **${naam(p.werk)}** ${zin(p.zin)}`), '');
  uit.push(reeks ? '## Publicaties' : '## Publicatie', '', ...mee.map(id => `- ${werken[id] ? apa(werken[id]) : id}${s.basis.samenvatting.includes(id) ? ' (alleen de samenvatting van de auteurs gelezen)' : ''}`), '');
  if (s.basis.niets.length) uit.push('Niet meegenomen, want alleen de titel is openbaar:', '', ...s.basis.niets.map(id => `- ${naam(id)}`), '');
  uit.push('## Citaten', '', ...s.steun.map((b, i) => `${i + 1}. ${reeks ? `${naam(b.werk)}, ` : ''}${waar(b.pagina)}: “${b.citaat}”${adres ? ` ${adres(b.werk, b.pagina, b.citaat)}` : ''}`), '');
  return uit.join('\n');
}
