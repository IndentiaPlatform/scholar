// De bladzijden waarin de wiki haar citaten nakijkt. Volledige teksten staan niet in Git en niet in een image, maar in de eigen
// bucket van Scholar. Dit draait vóór de wiki-motor start:  node server/wiki-bronnen.ts <doelbestand>
// Is de opslag weg, dan gaat de motor verder met het exemplaar van de vorige start.
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as wacht } from 'node:timers/promises';
import { documentenBron, onderteken } from './documenten.ts';

export const NAAM = 'wiki-bronnen.json';

export async function haalBronnen(env: Record<string, string | undefined>, doel: string, { pogingen = 6, pauze = 5000 } = {}): Promise<string> {
  const b = documentenBron(env);
  let fout = 'er is geen objectopslag ingesteld';
  for (let i = 0; b && 'bucket' in b && i < pogingen; i++) {
    if (i) await wacht(pauze);
    try {
      const { url, headers } = onderteken(b, NAAM), r = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`de objectopslag gaf ${r.status}`);
      const tekst = await r.text(), lijst = JSON.parse(tekst) as { bladzijden?: unknown[] }[];
      if (!Array.isArray(lijst) || !lijst.length || !lijst.every(x => Array.isArray(x.bladzijden))) throw new Error('het bestand heeft een andere vorm');
      await mkdir(dirname(doel), { recursive: true });
      await writeFile(`${doel}.nieuw`, tekst);
      await rename(`${doel}.nieuw`, doel);
      return `${lijst.length} publicaties, ${(tekst.length / 1e6).toFixed(1)} MB`;
    } catch (e) { fout = (e as Error).message; console.error(`wiki-bronnen, poging ${i + 1}: ${fout}`); }
  }
  if (existsSync(doel)) return `het vorige exemplaar, want ${fout}`;
  throw new Error(`geen bladzijden voor de wiki: ${fout}`);
}

if (import.meta.main) {
  const doel = process.argv[2];
  if (!doel) { console.error('gebruik: node server/wiki-bronnen.ts <doelbestand>'); process.exit(2); }
  console.log(`wiki-bronnen: ${await haalBronnen(process.env, doel)}`);
}
