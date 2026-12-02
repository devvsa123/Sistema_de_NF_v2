import Link from "next/link";
import { ehInterno, exigirUsuario } from "@/lib/auth";
import { etapasAtivas, prazoReprovada } from "@/lib/fluxo";
import { buscarNotas, listarEmpresas, ORDENS, POR_PAGINA, type Filtros } from "@/lib/notas";
import { cnpj, data, dias, linkNota, moeda } from "@/lib/format";
import { Farol, Selo, Vazio, Cabecalho } from "@/components/ui";
import { AbasBusca } from "@/components/AbasBusca";

export const metadata = { title: "Notas fiscais — Tramitação de NF" };

export default async function Notas({ searchParams }: PageProps<"/notas">) {
  const u = await exigirUsuario();
  const sp = await searchParams;
  const f: Filtros = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const interno = ehInterno(u);
  const [etapas, prazoReprov, empresas] = await Promise.all([etapasAtivas(), prazoReprovada(), interno ? listarEmpresas() : []]);
  const { linhas, total, valorTotal, pagina } = await buscarNotas(u, f, prazoReprov);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v) as [string, string][]);
    return p.toString();
  };
  const temFiltro = Object.entries(f).some(([k, v]) => v && k !== "pagina");

  return (
    <div className="space-y-4">
      <Cabecalho titulo={interno ? "Notas fiscais" : "Minhas notas fiscais"} descricao="Pesquise as notas pelo número, chave, empresa, OC ou empenho, ou procure pelos itens comprados.">
        <a href={`/api/notas/csv?${qs({ pagina: "" })}`} className="botao-sec">Exportar planilha (CSV)</a>
      </Cabecalho>
      <AbasBusca atual="notas" interno={interno} />

      <form className="cartao grid grid-cols-2 gap-3 p-4 md:grid-cols-4 lg:grid-cols-6" action="/notas">
        <label className="col-span-2">
          <span className="rotulo">Pesquisa livre</span>
          <input name="q" defaultValue={f.q} className="campo" placeholder="Nº da NF, chave, empresa, CNPJ, OC, empenho…" />
        </label>
        <label>
          <span className="rotulo">Situação</span>
          <select name="situacao" defaultValue={f.situacao ?? ""} className="campo">
            <option value="">Todas</option>
            <option value="aguardando_entrega">Aguardando entrega (agendadas)</option>
            <option value="em_tramite">Em trâmite (todas as etapas)</option>
            {interno && etapas.map((e) => <option key={e.id} value={`etapa:${e.id}`}>• {e.nome}</option>)}
            <option value="finalizada">{interno ? "Finalizada" : "Enviada para o COMRJ"}</option>
            <option value="reprovada">Reprovada</option>
            <option value="retirada">Retirada pelo fornecedor</option>
            <option value="concluidas">Todas as concluídas</option>
            {interno && <option value="armazenar">Para armazenar (arrecadadas, ainda não armazenadas)</option>}
          </select>
        </label>
        {interno && (
          <label>
            <span className="rotulo">Empresa</span>
            <select name="cnpj" defaultValue={f.cnpj ?? ""} className="campo">
              <option value="">Todas</option>
              {empresas.map((e) => <option key={e.cnpj} value={e.cnpj}>{e.nome}</option>)}
            </select>
          </label>
        )}
        <label>
          <span className="rotulo">Recebida de</span>
          <input type="date" name="de" defaultValue={f.de} className="campo" />
        </label>
        <label>
          <span className="rotulo">Recebida até</span>
          <input type="date" name="ate" defaultValue={f.ate} className="campo" />
        </label>
        <label>
          <span className="rotulo">Valor mínimo</span>
          <input name="vmin" defaultValue={f.vmin} className="campo" inputMode="decimal" />
        </label>
        <label>
          <span className="rotulo">Valor máximo</span>
          <input name="vmax" defaultValue={f.vmax} className="campo" inputMode="decimal" />
        </label>
        {interno && (
          <label>
            <span className="rotulo">Tempo total acima de (dias)</span>
            <input name="tmin" type="number" min={0} step={1} defaultValue={f.tmin} className="campo" placeholder="ex.: 40" title="NF com mais dias desde a chegada ao depósito (até hoje, ou até a conclusão)" />
          </label>
        )}
        {interno && (
          <label>
            <span className="rotulo">Tempo total até (dias)</span>
            <input name="tmax" type="number" min={0} step={1} defaultValue={f.tmax} className="campo" />
          </label>
        )}
        <label>
          <span className="rotulo">Ordenar por</span>
          <select name="ordem" defaultValue={f.ordem ?? ""} className="campo">
            {ORDENS.filter((o) => interno || !o.interno).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
          </select>
        </label>
        <label>
          <span className="rotulo">Dados da NF-e</span>
          <select name="xml" defaultValue={f.xml ?? ""} className="campo">
            <option value="">Tanto faz</option><option value="sim">Com XML ou PDF</option><option value="nao">Sem dados</option>
          </select>
        </label>
        {interno && (
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" name="atrasadas" value="1" defaultChecked={f.atrasadas === "1"} /> Somente fora do prazo
          </label>
        )}
        <div className="col-span-2 flex items-end gap-2">
          <button className="botao">Pesquisar</button>
          {temFiltro && <Link href="/notas" className="botao-sec">Limpar</Link>}
        </div>
      </form>

      <p className="text-sm text-slate-600">
        <strong>{total.toLocaleString("pt-BR")}</strong> nota(s) · valor total <strong>{moeda(valorTotal)}</strong>
      </p>

      {linhas.length === 0 ? (
        <Vazio>Nenhuma nota fiscal encontrada com esses filtros.</Vazio>
      ) : (
        <div className="cartao overflow-x-auto">
          <table className="tabela">
            <thead>
              <tr>
                <th>NF</th>{interno && <th>Empresa</th>}<th className="text-right">Valor</th><th>OC</th><th>Situação</th>
                <th>Recebida</th><th>{interno ? "Na etapa há" : "Última movimentação"}</th>{interno && <th>Tempo total</th>}
              </tr>
            </thead>
            <tbody>
              {linhas.map((n) => (
                <tr key={n.id}>
                  <td className="whitespace-nowrap">
                    <Link href={linkNota(n.id, `/notas?${qs({})}`)} className="font-semibold text-marinha hover:underline">{n.numero}</Link>
                    {n.fonte && <span title={n.fonte === "xml" ? "XML anexado" : n.fonte === "danfe" ? "Dados lidos do PDF da DANFE" : "Dados lidos do PDF da consulta na SEFAZ"} className="ml-1.5 rounded bg-slate-100 px-1 text-[10px] font-semibold uppercase text-slate-500">{n.fonte}</span>}
                    {interno && n.status === "em_tramite" && n.indicacao_reprovacao && <span className="ml-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">{n.indicacao_reprovacao === "tecnica" ? "Reprovação indicada" : "Reprovada na perícia"}</span>}
                    {interno && n.complemento_de && <span title="Entrega da falta de uma NF recebida a menor" className="ml-1.5 rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Complemento de falta</span>}
                    {interno && n.parcial && <span title={`NF Parcial: recebida a menor${n.parcial_motivo ? ` — ${n.parcial_motivo}` : ""}`} className="ml-1.5 rounded bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">NF Parcial</span>}
                    {interno && n.sob_medida && <span title="Material sob medida" className="ml-1.5 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Sob medida</span>}
                    {interno && <span className={`block text-xs ${n.arrecadada_em ? "text-emerald-700" : "text-amber-700"}`}>{n.arrecadada_em ? "Arrecadada" : "Não arrecadada"}</span>}
                  </td>
                  {interno && (
                    <td className="max-w-64">
                      {n.emit_nome}
                      <span className="block text-xs text-slate-400">{cnpj(n.emit_cnpj)}</span>
                    </td>
                  )}
                  <td className="whitespace-nowrap text-right tabular-nums">{moeda(n.valor)}</td>
                  <td className="whitespace-nowrap">{n.oc}</td>
                  <td>
                    <Selo nota={n} paraEmpresa={!interno} />
                    {interno && n.arrecadada_em && !n.armazenada_em && (n.status === "em_tramite" || n.status === "finalizada") && (
                      <span title="Arrecadada e ainda não armazenada" className="mt-1 block w-fit rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-200">Para armazenar</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">{n.status === "aguardando_entrega" ? <span className="text-violet-700">—</span> : data(n.recebida_em)}</td>
                  <td className="whitespace-nowrap">
                    {!interno ? data(n.etapa_desde) : n.status === "em_tramite" || n.status === "reprovada" ? (
                      <span className="inline-flex items-center gap-2">
                        <Farol dias={Number(n.dias_etapa)} prazo={n.status === "reprovada" ? prazoReprov : (n.prazo_dias ?? 0)} />
                        {dias(n.dias_etapa)}
                      </span>
                    ) : "—"}
                  </td>
                  {interno && <td className="whitespace-nowrap">{dias(n.dias_total)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {paginas > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          {pagina > 1 ? <Link className="botao-sec" href={`/notas?${qs({ pagina: String(pagina - 1) })}`}>← Anterior</Link> : <span />}
          <span>Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="botao-sec" href={`/notas?${qs({ pagina: String(pagina + 1) })}`}>Próxima →</Link>}
        </div>
      )}
    </div>
  );
}
