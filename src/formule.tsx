// Een formule als formule. Scholar gebruikt de KaTeX die bij de DocLang Viewer zit, en laadt hem pas als er een formule in beeld komt.
import { useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { Rust } from './vertaal.tsx';

interface Katex { renderToString(t: string, o: object): string }
const MAP = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/doclang-viewer/vendor/katex/katex.min`;
let bezig: Promise<Katex> | undefined;
const haal = (el: HTMLScriptElement | HTMLLinkElement) => new Promise<void>((goed, mis) => { el.onload = () => goed(); el.onerror = () => { el.remove(); mis(new Error('KaTeX niet geladen')); }; document.head.append(el); });
const katex = () => bezig ??= Promise.all([haal(Object.assign(document.createElement('script'), { src: `${MAP}.js` })), haal(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${MAP}.css` }))])
  .then(() => (window as unknown as { katex: Katex }).katex, e => { bezig = undefined; throw e; });

/** 0: nog niet geladen, 1: geladen, 2: er wordt afgedrukt. Alle formules volgen dezelfde stand, zodat een rapport met honderden formules maar één keer opnieuw getekend wordt. */
let stand = 0, k: Katex | undefined;
const kijkers = new Set<() => void>(), zetStand = (n: number) => { stand = n; kijkers.forEach(f => { f(); }); };
const volg = (f: () => void) => { kijkers.add(f); return () => { kijkers.delete(f); }; };
const laad = () => { katex().then(x => { if (!k) { k = x; zetStand(1); } }, () => {}); };
window.addEventListener('beforeprint', () => { if (k) flushSync(() => { zetStand(2); }); });
window.addEventListener('afterprint', () => { if (k) zetStand(1); });
const teken = (t: string) => { try { return k!.renderToString(t, { displayMode: true, throwOnError: true, strict: false, trust: false }); } catch { return ''; } };

/** KaTeX zet er MathML bij, dus een schermlezer leest de formule voor. Lukt het niet, dan staat er de LaTeX. Ver buiten beeld (`Rust`) tekenen we nog niet. */
export function Formule({ t }: { t: string }) {
  const rust = useContext(Rust), nu = useSyncExternalStore(volg, () => stand), ooit = useRef(false);
  if (!rust || nu === 2) ooit.current = true;
  useEffect(() => { if (!rust) laad(); }, [rust]);
  const mag = nu > 0 && ooit.current, html = useMemo(() => (mag ? teken(t) : ''), [mag, t]);
  return html ? <div className="formule" dangerouslySetInnerHTML={{ __html: html }} /> : <code className="block whitespace-pre-wrap break-words">{t}</code>;
}
