// Haalt in de browser de tekst uit een PDF- of tekstbestand. Het bestand zelf gaat nergens heen; alleen de gelezen tekst
// gaat naar de server, en niet meer pagina's dan Lexicon leest.
export interface GelezenBestand { naam: string; paginas: string[]; totaal: number }
const MAX_BYTES = 120 * 1024 * 1024;

export async function leesBestand(b: File, maxTekens: number, voortgang: (nu: number, totaal: number) => void): Promise<GelezenBestand> {
  if (b.size > MAX_BYTES) throw new Error('Dit bestand is groter dan 120 MB. Kies een kleiner bestand.');
  if (/\.(?:txt|md|markdown)$/i.test(b.name) || b.type.startsWith('text/')) {
    const paginas = (await b.text()).split('\f');
    return { naam: b.name, paginas: genoeg(paginas, maxTekens), totaal: paginas.length };
  }
  if (!/\.pdf$/i.test(b.name) && b.type !== 'application/pdf') throw new Error('Kies een PDF, een tekstbestand (.txt) of Markdown (.md).');
  // De oudere uitvoering van pdf.js werkt ook in browsers van een paar jaar geleden.
  const [pdf, werker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
  pdf.GlobalWorkerOptions.workerSrc = werker.default;
  const taak = pdf.getDocument({ data: new Uint8Array(await b.arrayBuffer()), disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  try {
    const d = await taak.promise, paginas: string[] = [];
    for (let i = 1, som = 0; i <= d.numPages && som <= maxTekens; i++) {
      const p = await d.getPage(i), t = await p.getTextContent();
      paginas.push(t.items.map(x => ('str' in x ? x.str + (x.hasEOL ? '\n' : '') : '')).join(''));
      som += paginas[i - 1].length;
      p.cleanup(); voortgang(i, d.numPages);
    }
    return { naam: b.name, paginas, totaal: d.numPages };
  } catch (e) {
    const n = (e as { name?: string }).name;
    if (n === 'PasswordException') throw new Error('Deze PDF is beveiligd met een wachtwoord. Sla een versie zonder wachtwoord op en probeer het opnieuw.');
    if (n === 'InvalidPDFException') throw new Error('Dit bestand is geen leesbare PDF.');
    throw e;
  } finally { void taak.destroy(); }
}
const genoeg = (p: string[], max: number) => { let som = 0; const uit: string[] = []; for (const x of p) { uit.push(x); som += x.length; if (som > max) break; } return uit.map((x, i) => (i ? x : x.slice(0, max))); };
