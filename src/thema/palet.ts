// Twee paletten met dezelfde betekenis: Grafiet voor donker, Papier voor licht. Overgenomen uit de ontwerpstudie
// poc-ui-clones/indentia-dss. IJsblauw is selectie, amber vraagt een blik van een mens, groen is in orde, rood is stuk.
import type { CinematicPalette } from '@indentia/ui/ops/cinematic/core';

export const GRAFIET: Partial<CinematicPalette> = {
  bg: '#0c121b', surface: '#111a25', surface2: '#17222f', surface3: '#213042', line: '#1f2c3a', lineStrong: '#3a4d62',
  fg: '#e8eff7', fg2: '#b6c5d4', fg3: '#90a3b6', fg4: '#7288a0',
  accent: '#82ceff', accentBright: '#c4e7ff', accentDim: '#24506e', accentFg: '#06202f',
  positive: '#7ed4b3', negative: '#f08d83', warning: '#f3b568', info: '#5b9fcb', glow: 'transparent',
};
export const PAPIER: Partial<CinematicPalette> = {
  bg: '#f3f5f7', surface: '#ffffff', surface2: '#eef2f5', surface3: '#e0e7ed', line: '#dde4ea', lineStrong: '#b4c1ce',
  fg: '#0e1722', fg2: '#3f4d5e', fg3: '#5b6878', fg4: '#76859a',
  accent: '#1a659f', accentBright: '#0f4b7a', accentDim: '#bcd9ee', accentFg: '#ffffff',
  positive: '#1c6b4c', negative: '#a8322a', warning: '#8a5200', info: '#7fb2d6', glow: 'transparent',
};
/** Voor vlakken die in beide thema's donker zijn: de voorkant van de startpagina en de band boven een pagina. */
export const NACHT: Partial<CinematicPalette> = {
  bg: '#0a1a33', surface: '#10264a', surface2: '#16305a', surface3: '#1f3e6d', line: '#24426f', lineStrong: '#4a6c9c',
  fg: '#f3f8ff', fg2: '#cddcf0', fg3: '#a9c0dd', fg4: '#86a2c6',
  accent: '#8ad3ff', accentBright: '#dff3ff', accentDim: '#28598c', accentFg: '#06203a',
  positive: '#7ed4b3', negative: '#f39a91', warning: '#f3b568', info: '#5b9fcb', glow: 'transparent',
};
/** De kleuren van een tekening die niet over een vakgebied gaat. */
export const HUIS = ['#0a1d3a', '#1d5a94', '#a9e2ff'] as const;
export const FONT = '"Inter", system-ui, sans-serif';
export const MONO = '"JetBrains Mono", ui-monospace, monospace';
export const DISPLAY = '"Space Grotesk", "Inter", sans-serif';
