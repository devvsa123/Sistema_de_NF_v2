import "server-only";
import { sql } from "./db";
import { correlacionarNota } from "./estoque";
import type { ItemNF } from "./nfe";

/** Caixas de uma NF para a fila: pelo padrão do estoque (CXP de cada item) ou, sem ele, pelos volumes declarados na NF. */
export type CaixasNF = { n: number; fonte: "cxp" | "nf"; parcial: boolean; detalhe: string };

/**
 * Total de caixas de cada NF (para montar as filas de contagem).
 * 1º: soma das caixas de cada item pelo CXP do estoque (como no TAV); 2º: volumes (qVol) informados na NF-e.
 * Se só parte dos itens tem CXP e a NF não informa os volumes, mostra a soma parcial (com "+").
 */
export async function caixasDasNotas(ids: number[]): Promise<Map<number, CaixasNF>> {
  const mapa = new Map<number, CaixasNF>();
  if (!ids.length) return mapa;
  const notas = await sql<{ id: number; emit_cnpj: string; itens: ItemNF[] | null; vol: number | null }[]>`
    select id, emit_cnpj, itens,
           (select sum(nullif(regexp_replace(v->>'qVol', '[^0-9]', '', 'g'), '')::numeric) from jsonb_array_elements(coalesce(dados->'transp'->'volumes', '[]'::jsonb)) v)::int as vol
    from notas where id in ${sql(ids)} and categoria = 'nf'`;
  const correl: Awaited<ReturnType<typeof correlacionarNota>>[] = [];
  for (let i = 0; i < notas.length; i += 12) correl.push(...(await Promise.all(notas.slice(i, i + 12).map((n) => correlacionarNota(n)))));
  notas.forEach((n, k) => {
    const linhas = correl[k].linhas;
    const comCxp = linhas.filter((l) => l.caixas);
    const cxp = comCxp.reduce((s, l) => s + (l.caixas?.total ?? 0), 0);
    const completo = linhas.length > 0 && comCxp.length === linhas.length;
    const vol = n.vol && n.vol > 0 ? n.vol : null;
    const nfTxt = vol ? `; a NF informa ${vol.toLocaleString("pt-BR")} volume(s)` : "";
    if (completo && cxp > 0) mapa.set(n.id, { n: cxp, fonte: "cxp", parcial: false, detalhe: `Pelo padrão do estoque (CXP de cada item)${nfTxt}` });
    else if (vol) mapa.set(n.id, { n: vol, fonte: "nf", parcial: false, detalhe: `Volumes informados na NF${cxp > 0 ? `; pelo padrão do estoque, ${comCxp.length} de ${linhas.length} itens somam ${cxp.toLocaleString("pt-BR")} caixa(s)` : " (itens sem caixa-padrão no estoque)"}` });
    else if (cxp > 0) mapa.set(n.id, { n: cxp, fonte: "cxp", parcial: true, detalhe: `Pelo padrão do estoque, só ${comCxp.length} de ${linhas.length} itens têm caixa-padrão (CXP): o total real é maior` });
  });
  return mapa;
}
