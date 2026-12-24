// De sterrenkaart op de voorpagina: elke publicatie is één ster, elk vakgebied een stelsel. De namen erbij zijn gewone links.
import { useEffect, useMemo, useRef, useState } from 'react';
import { GEBIED, type Gebied } from '../shared/gebied.ts';
import type { Facet } from '../shared/types.ts';
import { getal } from './delen.tsx';
import { hash, toeval, VERF } from './patroon.ts';
import { href } from './router.ts';

// Midden van elk stelsel als deel van het vlak. De twee grote krijgen de ruimte, de kleine staan eromheen.
const PLEK: Record<Gebied, readonly [number, number]> = { zee: [0.35, 0.46], lucht: [0.73, 0.33], materiaal: [0.14, 0.17], energie: [0.62, 0.72], digitaal: [0.88, 0.6], milieu: [0.37, 0.87], overig: [0.11, 0.78], ruimte: [0.91, 0.1], mens: [0.45, 0.09], defensie: [0.83, 0.9] };
/** Zoveel pixels loopt de tekening door buiten het vlak, zodat een stelsel aan de rand zacht uitloopt. Gelijk aan beeld.css. */
const RAND = 30;
interface Stelsel { g: Gebied; n: number; r: number; sch: number; plat: number; sterren: Float32Array }
function maak(f: Facet[]): Stelsel[] {
  const max = Math.max(...f.map(x => x.aantal));
  return f.map(x => {
    const g = x.id as Gebied, r = toeval(hash(g)), armen = x.aantal > 600 ? 3 : 2, s = new Float32Array(x.aantal * 4);
    // Per ster: hoek, afstand, grootte en helderheid. Dicht in het midden, uitwaaierend langs de armen.
    for (let i = 0; i < x.aantal; i++) { const d = r() ** 0.62, arm = Math.floor(r() * armen), wijk = (r() - 0.5) * (1.5 - d * 0.75); s[i * 4] = (arm / armen) * Math.PI * 2 + d * 3.3 + wijk; s[i * 4 + 1] = d * (0.94 + r() * 0.16); s[i * 4 + 2] = 0.45 + r() ** 5 * 1.7; s[i * 4 + 3] = 0.35 + r() * 0.65; }
    return { g, n: x.aantal, r: 0.36 + 0.64 * Math.sqrt(x.aantal / max), sch: -0.5 + r() * 0.9, plat: 0.5 + r() * 0.22, sterren: s };
  });
}
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(' ');

export function Melkweg({ facet }: { facet: Facet[] }) {
  const doek = useRef<HTMLCanvasElement>(null), l = useMemo(() => maak(facet), [facet]), [licht, zetLicht] = useState<Gebied | null>(null), aan = useRef(licht); aan.current = licht;
  useEffect(() => {
    const c = doek.current!, x = c.getContext('2d')!, stil = matchMedia('(prefers-reduced-motion: reduce)'); let klok = 0, vorig = 0, t = 0, zicht = true, B = 0, H = 0;
    const meet = () => { const q = Math.min(2, devicePixelRatio || 1); B = c.clientWidth - 2 * RAND; H = c.clientHeight - 2 * RAND; /* Op een telefoon is de kaart verborgen. */ if (B <= 0 || H <= 0) return; c.width = c.clientWidth * q; c.height = c.clientHeight * q; x.setTransform(q, 0, 0, q, RAND * q, RAND * q); teken(); };
    const teken = () => {
      if (B <= 0 || H <= 0) return;
      x.clearRect(-RAND, -RAND, B + 2 * RAND, H + 2 * RAND); x.globalCompositeOperation = 'lighter';
      for (const s of l) {
        const cx = PLEK[s.g][0] * B, cy = PLEK[s.g][1] * H, R = s.r * Math.min(B * 0.27, H * 0.33), kleur = rgb(VERF[s.g][1]), ster = rgb(VERF[s.g][2]), dof = aan.current && aan.current !== s.g ? 0.28 : 1, cs = Math.cos(s.sch), sn = Math.sin(s.sch), draai = t * (0.045 - s.r * 0.018);
        x.save(); x.translate(cx, cy); x.rotate(s.sch); x.scale(1, s.plat); const g = x.createRadialGradient(0, 0, 0, 0, 0, R * 1.25); g.addColorStop(0, `rgb(${ster} / ${0.5 * dof})`); g.addColorStop(0.16, `rgb(${kleur} / ${0.42 * dof})`); g.addColorStop(0.55, `rgb(${kleur} / ${0.13 * dof})`); g.addColorStop(1, `rgb(${kleur} / 0)`); x.fillStyle = g; x.beginPath(); x.arc(0, 0, R * 1.25, 0, 7); x.fill(); x.restore();
        // In drie tinten van helderheid, zodat één vulling per groep genoeg is.
        for (let h = 0; h < 3; h++) { x.fillStyle = `rgb(${h === 2 ? '255 255 255' : ster} / ${[0.36, 0.66, 0.95][h] * dof})`; x.beginPath(); for (let i = 0; i < s.n; i++) { const o = i * 4, v = s.sterren[o + 3]; if (Math.min(2, Math.floor((v - 0.35) / 0.2167)) !== h) continue; const a = s.sterren[o] + draai / (0.35 + s.sterren[o + 1]), d = s.sterren[o + 1] * R, px = Math.cos(a) * d, py = Math.sin(a) * d * s.plat, X = cx + px * cs - py * sn, Y = cy + px * sn + py * cs, m = s.sterren[o + 2]; if (m < 0.9) x.rect(X - m / 2, Y - m / 2, m * 1.3, m * 1.3); else { x.moveTo(X + m * 0.8, Y); x.arc(X, Y, m * 0.8, 0, 7); } } x.fill(); }
      }
    };
    // Dertig beelden per seconde is genoeg voor deze langzame draai; buiten beeld staat alles stil.
    const loop = (nu: number) => { klok = requestAnimationFrame(loop); if (nu - vorig < 33) return; t += Math.min(0.1, (nu - vorig) / 1000); vorig = nu; teken(); };
    const ga = () => { cancelAnimationFrame(klok); if (zicht && !stil.matches && !document.hidden) { vorig = performance.now(); klok = requestAnimationFrame(loop); } else teken(); };
    const r = new ResizeObserver(meet), o = new IntersectionObserver(e => { zicht = e[0].isIntersecting; ga(); }); r.observe(c); o.observe(c); document.addEventListener('visibilitychange', ga); stil.addEventListener('change', ga); meet(); ga();
    return () => { cancelAnimationFrame(klok); r.disconnect(); o.disconnect(); document.removeEventListener('visibilitychange', ga); stil.removeEventListener('change', ga); };
  }, [l]);
  return (
    <div className="melkweg"><canvas ref={doek} aria-hidden="true" />
      <ul aria-label="Vakgebieden">{l.map(s => <li key={s.g} style={{ left: `${PLEK[s.g][0] * 100}%`, top: `${PLEK[s.g][1] * 100}%`, ['--r' as string]: s.r }}><a href={href('/zoeken', { gebied: s.g })} onPointerEnter={() => zetLicht(s.g)} onPointerLeave={() => zetLicht(null)} onFocus={() => zetLicht(s.g)} onBlur={() => zetLicht(null)}><b>{GEBIED[s.g].naam}</b><small>{getal(s.n)}</small></a></li>)}</ul>
    </div>
  );
}
