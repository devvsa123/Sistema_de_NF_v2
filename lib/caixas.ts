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
export async function caixasDasNotas(ids: number[], op: { guardado?: boolean } = {}): Promise<Map<number, CaixasNF>> {
  const mapa = new Map<number, CaixasNF>();
  ids = [...new Set(ids)];
  if (!ids.length) return mapa;
  // guardado: usa o cálculo salvo (até 24 h) e só calcula as NF que faltam (Gerencial, períodos longos)
  if (op.guardado) {
    const salvos = await sql<{ nota_id: number; n: number | null; fonte: "cxp" | "nf" | null; parcial: boolean; detalhe: string | null }[]>`
      select nota_id, n, fonte, parcial, detalhe from nota_caixas where nota_id in ${sql(ids)} and calculado_em > now() - interval '24 hours'`;
    for (const r of salvos) if (r.n !== null && r.fonte) mapa.set(r.nota_id, { n: r.n, fonte: r.fonte, parcial: r.parcial, detalhe: r.detalhe ?? "" });
    const feitos = new Set(salvos.map((r) => r.nota_id));
    ids = ids.filter((id) => !feitos.has(id));
    if (!ids.length) return mapa;
  }
  const novos = await calcular(ids);
  for (const [id, c] of novos) if (c) mapa.set(id, c);
  // salva (também as NF sem caixas conhecidas, para não recalcular à toa)
  const linhas = [...novos].map(([id, c]) => ({ nota_id: id, n: c?.n ?? null, fonte: c?.fonte ?? null, parcial: c?.parcial ?? false, detalhe: c?.detalhe ?? null }));
  for (let i = 0; i < linhas.length; i += 500)
    await sql`insert into nota_caixas ${sql(linhas.slice(i, i + 500), "nota_id", "n", "fonte", "parcial", "detalhe")}
              on conflict (nota_id) do update set n = excluded.n, fonte = excluded.fonte, parcial = excluded.parcial, detalhe = excluded.detalhe, calculado_em = now()`;
  return mapa;
}

async function calcular(ids: number[]): Promise<Map<number, CaixasNF | null>> {
  const mapa = new Map<number, CaixasNF | null>();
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
    mapa.set(n.id, null);
    if (completo && cxp > 0) mapa.set(n.id, { n: cxp, fonte: "cxp", parcial: false, detalhe: `Pelo padrão do estoque (CXP de cada item)${nfTxt}` });
    else if (vol) mapa.set(n.id, { n: vol, fonte: "nf", parcial: false, detalhe: `Volumes informados na NF${cxp > 0 ? `; pelo padrão do estoque, ${comCxp.length} de ${linhas.length} itens somam ${cxp.toLocaleString("pt-BR")} caixa(s)` : " (itens sem caixa-padrão no estoque)"}` });
    else if (cxp > 0) mapa.set(n.id, { n: cxp, fonte: "cxp", parcial: true, detalhe: `Pelo padrão do estoque, só ${comCxp.length} de ${linhas.length} itens têm caixa-padrão (CXP): o total real é maior` });
  });
  return mapa;
}
