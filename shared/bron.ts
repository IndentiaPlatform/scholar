import type { RdfTerm } from './rdf-tekst.ts';
export interface BronRegel { graaf: string; s: RdfTerm; p: string; o: RdfTerm }
/** Alles wat de graaf over één adres weet. `genoemd`: beoordelingen die dit adres in een tripelterm noemen, zonder het te beweren. */
export interface BronAntwoord { iri: string; klassen: string[]; namen: Record<string, string>; uit: BronRegel[]; in: BronRegel[]; genoemd: BronRegel[]; aantalIn: number; afgekapt: boolean }
