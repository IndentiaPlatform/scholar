// "In de wiki" op de pagina van een publicatie of een begrip. Staat de wiki uit, of noemt zij dit niet, dan staat er niets.
import type { Vermelding } from '../../shared/wiki.ts';
import { useApi } from '../api.ts';
import { href } from '../router.ts';
import { useSessie } from '../sessie.ts';
import { Vlak } from '../ui.tsx';

export function InWiki({ werk, begrip }: { werk?: string; begrip?: string }) {
  const { wiki, gast } = useSessie(), l = useApi<Vermelding[]>(wiki && !gast ? `/wiki/bij?${new URLSearchParams(werk ? { werk } : { begrip: begrip! })}` : null).data;
  if (!l?.length) return null;
  return (
    <Vlak className="flex flex-col gap-2.5 text-[14px]"><h2 className="text-[14px] font-semibold text-cine-fg">In de wiki</h2>
      <ul className="compact">{l.map(v => <li key={v.artikel}><a href={href('/wiki', { artikel: v.artikel, zin: v.zinnen[0]?.id })}>{v.titel}</a><small>{v.zinnen.length === 0 ? 'Eigen artikel' : `${v.zinnen.length} ${v.zinnen.length === 1 ? 'zin' : 'zinnen'} ${werk ? 'uit deze publicatie' : 'hierover'}`}</small></li>)}</ul></Vlak>
  );
}
