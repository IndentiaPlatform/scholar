// Het tekenvlak onder de graafweergaven: knopen zijn gewone HTML (scherp op elke zoom, te bereiken met het toetsenbord), lijnen en
// gloed liggen er als één SVG onder. Schuiven, zoomen en knijpen doet React Flow.
import { ReactFlow, ReactFlowProvider, MiniMap, useReactFlow, ViewportPortal, type Node, type NodeChange, type NodeProps } from '@xyflow/react';
import { Minus, Plus, Scan } from 'lucide-react';
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Opmaak, Plek, Vorm } from './graafopmaak.ts';
import { loop, plaatsNamen, type VlakLijn } from './graaflijn.ts';
import { hash } from './patroon.ts';

export interface VlakKnoop { id: string; /** Voor lijnen en de overzichtskaart. */ kleur: string; /** Wat een schermlezer zegt. */ naam: string; /** De kleur van de streek eronder. */ gloed?: string; midden?: boolean }

const Licht = createContext<{ bij: ReadonlySet<string> | null; keus: string | null; beeld: (id: string) => ReactNode }>({ bij: null, keus: null, beeld: () => null });
const Vak = memo(function Vak({ id, data }: NodeProps<Node<{ t: number }>>) {
  const { bij, keus, beeld } = useContext(Licht);
  return <div className="graafknoop" data-stand={keus === id ? 'keus' : !bij ? undefined : bij.has(id) ? 'bij' : 'vaag'} style={{ ['--t' as string]: `${data.t}ms` }}>{beeld(id)}</div>;
});
const SOORTEN = { vak: Vak };

function Onderlaag({ plek, knopen, lijnen, licht, vorm, as, strook, benoem, streken }: { benoem?: boolean; streken?: GraafVlakProps['streken']; plek: Map<string, Plek>; knopen: Map<string, VlakKnoop>; lijnen: VlakLijn[]; licht: string | null; vorm: Vorm; as?: Opmaak['as']; strook?: Opmaak['strook'] }) {
  const rust = Math.max(0.24, Math.min(0.62, 1.05 - Math.log10(lijnen.length + 1) * 0.34)), geraakt = licht ? lijnen.filter(l => l.van === licht || l.naar === licht) : [], gloed = [...new Set([...knopen.values()].flatMap(k => k.gloed ?? []))];
  const wie = geraakt.length ? geraakt : benoem && !licht ? lijnen : [], namen = useMemo(() => plaatsNamen(wie, plek, vorm), [licht, benoem, lijnen, plek, vorm]); // eslint-disable-line react-hooks/exhaustive-deps
  const teken = (l: VlakLijn, aan: boolean) => {
    const a = plek.get(l.van), c = plek.get(l.naar); if (!a || !c) return null;
    const p = loop(a, c, vorm, l.id, l.pijl), g = `l-${aan ? 'a' : ''}${hash(l.id).toString(36)}`, kleur = l.kleur ?? `url(#${g})`, dik = (l.dik ?? 1.5) + (aan ? 0.9 : 0);
    return (
      <g key={l.id} opacity={licht && !aan ? 0.09 : aan ? 1 : l.kleur ? Math.max(0.7, rust) : rust}>
        {!l.kleur && <linearGradient id={g} gradientUnits="userSpaceOnUse" x1={a.x} y1={a.y} x2={c.x} y2={c.y}><stop stopColor={knopen.get(l.van)!.kleur} /><stop offset="1" stopColor={knopen.get(l.naar)!.kleur} /></linearGradient>}
        <path d={p.d} fill="none" stroke={kleur} strokeWidth={dik} strokeDasharray={l.streep} strokeLinecap="round" />
        {(aan || l.stroomt) && !l.streep && <path d={p.d} fill="none" stroke={kleur} strokeWidth={dik + 2.2} strokeLinecap="round" className="graafstroom" />}
        {l.pijl && <path d="M0 0L-9 -4.6L-7 0L-9 4.6z" transform={`translate(${p.e[0]} ${p.e[1]}) rotate(${(p.h * 180) / Math.PI})`} fill={l.kleur ?? knopen.get(l.naar)!.kleur} />}
      </g>
    );
  };
  return (
    <ViewportPortal>
      <svg className="graaf-onderlaag" width="1" height="1" aria-hidden="true">
        <defs>{gloed.map(k => <radialGradient key={k} id={`g-${hash(k).toString(36)}`}><stop stopColor={k} stopOpacity=".2" /><stop offset=".5" stopColor={k} stopOpacity=".1" /><stop offset="1" stopColor={k} stopOpacity="0" /></radialGradient>)}</defs>
        <g className="graaf-gloed">{[...knopen.values()].map(k => { const p = k.gloed && plek.get(k.id); return p ? <circle key={k.id} cx={p.x} cy={p.y} r={k.midden ? 250 : 150} fill={`url(#g-${hash(k.gloed!).toString(36)})`} /> : null; })}</g>
        {as && strook && <g className="graaf-as">{as.map(j => <g key={j.jaar}><line x1={j.x} x2={j.x} y1={strook.y1} y2={strook.y2 + 12} /><text x={j.x} y={strook.y2 + 31} textAnchor="middle">{j.jaar}</text></g>)}<line className="as" x1={as[0].x - 60} x2={as.at(-1)!.x + 60} y1={strook.y2 + 12} y2={strook.y2 + 12} /></g>}
        {streken?.map(s => <text key={s.naam} className="graaf-streek" x={s.x} y={s.y} textAnchor="middle" fill={s.kleur}>{s.naam}</text>)}
        <g key={vorm} className="graaf-lijnen">{lijnen.filter(l => !geraakt.includes(l)).map(l => teken(l, false))}{geraakt.map(l => teken(l, true))}</g>
      </svg>
      {namen.length > 0 && <div className="graaf-namen" aria-hidden="true">{namen.map(l => <span key={l.id} style={{ transform: `translate(-50%, -50%) translate(${l.x}px, ${l.y}px)` }}>{l.naam}</span>)}</div>}
    </ViewportPortal>
  );
}

export interface GraafVlakProps {
  opmaak: Opmaak; vorm: Vorm; knopen: VlakKnoop[]; lijnen: VlakLijn[]; beeld: (id: string) => ReactNode; keus: string | null; kies: (id: string | null) => void; dubbel?: (id: string) => void;
  /** Wat de lezer heeft uitgezet. */ weg?: ReadonlySet<string>; naam: string; /** Zet de naam altijd bij elke lijn, niet pas bij aanwijzen. */ benoem?: boolean; /** Grote namen op de achtergrond, zoals op een landkaart. */ streken?: { naam: string; x: number; y: number; kleur: string }[]; children?: ReactNode; /** Ruimte rechts die een paneel bedekt. */ paneel?: number; /** Laat het vlak weten welke knoop in beeld moet. */ zoek?: { id: string; n: number } | null;
}
function Binnen({ opmaak, vorm, knopen, lijnen, beeld, keus, kies, dubbel, weg, naam, benoem, streken, children, paneel = 0, zoek }: GraafVlakProps) {
  const rf = useReactFlow(), doos = useRef<HTMLDivElement>(null), [wijs, zetWijs] = useState<string | null>(null), [verzet, zetVerzet] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map()), [breed, zetBreed] = useState(false);
  useEffect(() => zetVerzet(new Map()), [opmaak]);
  const per = useMemo(() => new Map(knopen.map(k => [k.id, k])), [knopen]), plek = useMemo(() => { const m = new Map<string, Plek>(); for (const [id, p] of opmaak.plek) if (!weg?.has(id)) { const v = verzet.get(id); m.set(id, v ? { ...p, ...v } : p); } return m; }, [opmaak, verzet, weg]);
  const nodes = useMemo<Node<{ t: number }>[]>(() => [...plek].map(([id, p]) => ({ id, type: 'vak', position: { x: p.x - p.b / 2, y: p.y - p.h / 2 }, width: p.b, height: p.h, data: { t: Math.min(420, Math.hypot(p.x, p.y) * 0.45) }, ariaLabel: per.get(id)?.naam, connectable: false, deletable: false })), [plek, per]);
  const licht = wijs ?? keus, bij = useMemo(() => { if (!licht || !plek.has(licht)) return null; const s = new Set([licht]); for (const l of lijnen) { if (l.van === licht) s.add(l.naar); if (l.naar === licht) s.add(l.van); } return s; }, [licht, lijnen, plek]);
  const over = useMemo(() => lijnen.filter(l => plek.has(l.van) && plek.has(l.naar)), [lijnen, plek]);

  /** Alles in beeld. Past het alleen onleesbaar klein, dan blijft de tekst leesbaar en staat het midden van het beeld in het midden. */
  const pas = useCallback((duur = 0, onder = (doos.current?.clientWidth ?? 0) > 900 ? 0.46 : 0.62) => {
    const el = doos.current; if (!el || !opmaak.plek.size) return;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity; for (const p of opmaak.plek.values()) { x1 = Math.min(x1, p.x - p.b / 2); x2 = Math.max(x2, p.x + p.b / 2); y1 = Math.min(y1, p.y - p.h / 2); y2 = Math.max(y2, p.y + p.h / 2); }
    const b = el.clientWidth, h = el.clientHeight, past = Math.min((b - 36) / (x2 - x1), (h - 36) / (y2 - y1)), zoom = Math.max(onder, Math.min(1.15, past)), m = past < onder ? opmaak.plek.get(knopen.find(k => k.midden)?.id ?? '') : undefined;
    void rf.setViewport({ x: b / 2 - (m?.x ?? (x1 + x2) / 2) * zoom, y: h / 2 - (m?.y ?? (y1 + y2) / 2) * zoom, zoom }, { duration: duur });
  }, [opmaak, knopen, rf]);
  const pasNu = useRef(pas); pasNu.current = pas;
  useEffect(() => { pas(); }, [pas]);
  useEffect(() => { const el = doos.current!, r = new ResizeObserver(() => { zetBreed(el.clientWidth > 860 && el.clientHeight > 440); pasNu.current(); }); r.observe(el); return () => r.disconnect(); }, []);
  // Een gekozen knoop mag niet onder het paneel verdwijnen.
  const naar = useCallback((id: string, midden: boolean) => { const p = opmaak.plek.get(id), el = doos.current; if (!p || !el) return; const v = rf.getViewport(), x = p.x * v.zoom + v.x, y = p.y * v.zoom + v.y, ruim = el.clientWidth - paneel; if (midden || x > ruim - 40 || x < 20 || y < 20 || y > el.clientHeight - 20) void rf.setViewport({ ...v, x: v.x + ruim / 2 - x, y: v.y + el.clientHeight / 2 - y }, { duration: 320 }); }, [opmaak, paneel, rf]);
  useEffect(() => { if (keus && paneel) naar(keus, false); }, [keus]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (zoek) naar(zoek.id, true); }, [zoek]); // eslint-disable-line react-hooks/exhaustive-deps

  const wijzig = useCallback((l: NodeChange[]) => {
    const p = l.flatMap(w => (w.type === 'position' && w.position ? [w] : [])); if (p.length) zetVerzet(o => { const n = new Map(o); for (const w of p) { const q = opmaak.plek.get(w.id)!; n.set(w.id, { x: w.position!.x + q.b / 2, y: w.position!.y + q.h / 2 }); } return n; });
    for (const w of l) if (w.type === 'select' && w.selected) kies(w.id);
  }, [opmaak, kies]);
  return (
    <Licht.Provider value={useMemo(() => ({ bij, keus, beeld }), [bij, keus, beeld])}>
      <div ref={doos} className="graafdoek" role="group" aria-label={naam}>
        <ReactFlow nodes={nodes} edges={LEEG} nodeTypes={SOORTEN} onNodesChange={wijzig} onNodeClick={(_, n) => kies(n.id)} onPaneClick={() => kies(null)} onNodeDoubleClick={(_, n) => dubbel?.(n.id)} onNodeMouseEnter={(_, n) => zetWijs(n.id)} onNodeMouseLeave={() => zetWijs(null)} zoomOnDoubleClick={false} minZoom={0.12} maxZoom={2.2} nodesConnectable={false} edgesFocusable={false} selectNodesOnDrag={false} nodeDragThreshold={4} deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null} attributionPosition="bottom-right" ariaLabelConfig={ZEG}>
          <Onderlaag plek={plek} knopen={per} lijnen={over} licht={bij ? licht : null} vorm={vorm} as={opmaak.as} strook={opmaak.strook} benoem={benoem} streken={streken} />
          {breed && nodes.length > 24 && <MiniMap pannable zoomable position="bottom-left" nodeColor={n => per.get(n.id)?.kleur ?? '#888'} nodeBorderRadius={12} nodeStrokeWidth={0} ariaLabel="Overzicht van de hele graaf" style={{ width: 168, height: 104 }} />}
        </ReactFlow>
        <div className="graafknoppen"><button type="button" className="icoonknop" aria-label="Inzoomen" title="Inzoomen" onClick={() => void rf.zoomIn({ duration: 160 })}><Plus /></button><button type="button" className="icoonknop" aria-label="Uitzoomen" title="Uitzoomen" onClick={() => void rf.zoomOut({ duration: 160 })}><Minus /></button><button type="button" className="icoonknop" aria-label="Alles in beeld" title="Alles in beeld" onClick={() => pas(260, 0.12)}><Scan /></button></div>
        {children}
      </div>
    </Licht.Provider>
  );
}
const LEEG: never[] = [], ZEG = { 'node.a11yDescription.default': 'Druk op Enter om deze knoop te kiezen, met de pijltjes verplaatst u hem.', 'node.a11yDescription.keyboardDisabled': 'Druk op Enter om deze knoop te kiezen.' };
export const GraafVlak = (p: GraafVlakProps) => <ReactFlowProvider><Binnen {...p} /></ReactFlowProvider>;

/** De maat van het vlak, afgerond zodat niet elke pixel een nieuwe opmaak geeft. */
export function useVlakmaat<T extends HTMLElement>(): [React.RefObject<T | null>, { b: number; h: number } | null] {
  const ref = useRef<T>(null), [m, zet] = useState<{ b: number; h: number } | null>(null);
  useEffect(() => { const el = ref.current; if (!el) return; const meet = () => { const b = Math.round(el.clientWidth / 80) * 80, h = Math.round(el.clientHeight / 80) * 80; if (b && h) zet(o => (o && o.b === b && o.h === h ? o : { b, h })); }; meet(); const r = new ResizeObserver(meet); r.observe(el); return () => r.disconnect(); }, []);
  return [ref, m];
}
