// Een tabel als CSV-bestand. Een cel die met = + - @ begint krijgt een apostrof, zodat een rekenprogramma hem niet uitvoert.
const cel = (v: unknown) => { const s = v === undefined || v === null ? '' : String(v), t = /^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s) ? `'${s}` : s; return /[",;\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export const csvTekst = (koppen: string[], rijen: unknown[][]) => `\ufeff${[koppen, ...rijen].map(r => r.map(cel).join(';')).join('\r\n')}\r\n`;
export function haalBestand(naam: string, inhoud: string, soort = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([inhoud], { type: soort })), a = document.createElement('a');
  a.href = url; a.download = naam; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
