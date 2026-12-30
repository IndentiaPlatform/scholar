// Hulpjes voor het wegen en samenvoegen van lijsten die uit IndentiaDB komen. Het zoeken zelf
// (woorden, BM25-gewichten, vectoren en top-k) gebeurt volledig in IndentiaDB; er staat hier geen index.

/** Hoe zwaar letterlijke woorden meetellen naast betekenis. Wordt als `text_weight` naar /rdf-search/query gestuurd. */
export const WOORDGEWICHT = 0.3;

/** Lijsten om en om samenvoegen, zodat geen enkele deelvraag wordt weggedrukt. */
export function verweef<T>(lijsten: readonly (readonly T[])[], n: number, sleutel: (x: T) => unknown): T[] {
  const uit = new Map<unknown, T>();
  for (let r = 0; uit.size < n && lijsten.some(l => r < l.length); r++) for (const l of lijsten) if (r < l.length && uit.size < n && !uit.has(sleutel(l[r]!))) uit.set(sleutel(l[r]!), l[r]!);
  return [...uit.values()];
}
