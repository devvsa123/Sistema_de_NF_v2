"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { acaoFinalizarAdmin, acaoReclassificar, acaoTramitar } from "@/app/acoes/notas";
import { linkNota } from "@/lib/format";
import type { Acao } from "@/lib/fluxo";
import { ComentariosNota } from "./ComentariosNota";
import { CampoIdPa } from "./CampoIdPa";
import { ItensRapidos } from "./ItensRapidos";
import { BotaoDocumentos } from "./DocumentosProcesso";

export type LinhaFila = {
  id: number; etapaId: number | null; numero: string; empresa: string; valor: string; oc: string; dias: string; farol: "verde" | "amarelo" | "vermelho" | null;
  obs: string; comentarios: number; docs: number; docsFaltando: string; faltaDocs?: string[]; faltaAssinaturas?: string[]; sobMedida: boolean; servico: boolean; parcial?: boolean; parcialMotivo?: string; pendenciasAdmin?: string[]; complemento?: boolean; reprovacao: string; idPa: string; editaIdPa: boolean; exigeIdPa: boolean; obsOc: string; arrecadada: boolean; recebida: string; total: string; situacao?: string;
  caixas?: { n: number; fonte: "cxp" | "nf"; parcial: boolean; detalhe: string } | null; // total de caixas da NF (padrão do estoque ou volumes da NF)
};
export type BotaoFila = { acao: Acao; rotulo: string; estilo?: "principal" | "sec" | "perigo" };

const COR = { verde: "bg-emerald-500", amarelo: "bg-amber-400", vermelho: "bg-red-500" };

export function FilaTabela({ linhas, botoes, mostrarArrecadacao, laudo = false, docsRecebimento = false, minutaTav = false, finalizarAdmin = false, reclassificar, mapas = false, volta }: { linhas: LinhaFila[]; botoes: BotaoFila[]; mostrarArrecadacao: boolean; laudo?: boolean; docsRecebimento?: boolean; minutaTav?: boolean; finalizarAdmin?: boolean; reclassificar?: "nf" | "mapa"; mapas?: boolean; volta?: string }) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [filtro, setFiltro] = useState("");
  const [obs, setObs] = useState("");
  const [reprovando, setReprovando] = useState(false);
  const [visual, setVisual] = useState("");
  const [lab, setLab] = useState("");
  const [retorno, setRetorno] = useState<{ feitas: number; erros: string[] } | null>(null);
  const [pendente, iniciar] = useTransition();

  const visiveis = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    return t ? linhas.filter((l) => `${l.numero} ${l.empresa} ${l.oc}`.toLowerCase().includes(t)) : linhas;
  }, [linhas, filtro]);
  const todasMarcadas = visiveis.length > 0 && visiveis.every((l) => sel.has(l.id));
  // total de caixas das NF selecionadas (ou das que estão à vista), para montar as filas de contagem
  const somaCaixas = (ls: LinhaFila[]) => ({ n: ls.reduce((s, l) => s + (l.caixas?.n ?? 0), 0), incompleto: ls.some((l) => !l.caixas || l.caixas.parcial) });
  const caixasResumo = mapas ? null : somaCaixas(sel.size ? linhas.filter((l) => sel.has(l.id)) : visiveis);

  function alternar(id: number) {
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }

  function executar(acao: Acao) {
    const ids = linhas.filter((l) => sel.has(l.id)).map((l) => l.id);
    if (!ids.length) return;
    if (acao === "reprovar" && !reprovando) return setReprovando(true);
    iniciar(async () => {
      const r = await acaoTramitar(ids, acao, { obs, visual, laboratorial: lab, etapasEsperadas: Object.fromEntries(linhas.filter((l) => sel.has(l.id)).map((l) => [l.id, l.etapaId])) });
      setRetorno(r);
      if (r.feitas) {
        setSel(new Set());
        setObs("");
        setReprovando(false);
        setVisual("");
        setLab("");
      }
    });
  }

  function reclassificarSel() {
    const ids = linhas.filter((l) => sel.has(l.id)).map((l) => l.id);
    if (!ids.length || !reclassificar) return;
    const alvo = reclassificar === "mapa" ? "Mapa de devolução" : "NF";
    if (!window.confirm(`Reclassificar ${ids.length} registro(s) como ${alvo}?${reclassificar === "mapa" ? "\n\nEles saem do trâmite e das metas das NF e passam para o trâmite de Mapas de devolução, na mesma etapa." : ""}`)) return;
    iniciar(async () => {
      const r = await acaoReclassificar(ids, reclassificar);
      setRetorno(r);
      if (r.feitas) setSel(new Set());
    });
  }

  function finalizarDireto() {
    const ids = linhas.filter((l) => sel.has(l.id)).map((l) => l.id);
    if (!ids.length) return;
    const motivo = obs.trim() || "Documentos arquivados nas pastas da rede.";
    if (!window.confirm(`Finalizar ${ids.length} NF sem exigir documentos, assinaturas nem pacote final?\n\nMotivo que vai para o histórico:\n"${motivo}"`)) return;
    iniciar(async () => {
      const r = await acaoFinalizarAdmin(ids, motivo);
      setRetorno(r);
      if (r.feitas) { setSel(new Set()); setObs(""); }
    });
  }

  return (
    <div className="space-y-3">
      <div className="cartao overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-3 py-2">
          <input className="campo max-w-xs" placeholder={mapas ? "Filtrar por número do mapa ou CAM…" : "Filtrar por número, empresa ou OC…"} value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          <span className="text-sm text-slate-500">{sel.size ? `${sel.size} selecionada(s)` : `${visiveis.length} nota(s)`}</span>
          {caixasResumo && caixasResumo.n > 0 && (
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-sm font-semibold text-amber-900 ring-1 ring-amber-200" title={caixasResumo.incompleto ? "Algumas NF não têm o total de caixas conhecido (sem caixa-padrão no estoque nem volumes na NF): o total real é maior." : "Soma das caixas das NF"}>
              📦 {caixasResumo.n.toLocaleString("pt-BR")}{caixasResumo.incompleto ? "+" : ""} caixa(s){sel.size ? " nas selecionadas" : ""}
            </span>
          )}
        </div>
        {/* a tabela rola dentro do quadro: as barras de rolagem (lateral e vertical) ficam sempre à vista, e o cabeçalho fica fixo */}
        <div className="max-h-[calc(100vh-10rem)] min-h-72 overflow-auto">
          <table className="tabela tabela-fixa">
            <thead>
              <tr>
                <th className="w-8">
                  <input
                    type="checkbox" aria-label="Selecionar todas" checked={todasMarcadas}
                    onChange={() => setSel(todasMarcadas ? new Set() : new Set(visiveis.map((l) => l.id)))}
                  />
                </th>
                {mapas ? <><th>Mapa</th><th>CAM</th></> : <><th>NF</th><th>Empresa</th><th className="text-right">Valor</th><th>OC</th><th className="text-right" title="Total de caixas da NF: pelo padrão do estoque (CXP de cada item) ou, sem ele, pelos volumes informados na NF">Cx.</th><th>ID de PA</th></>}<th title="A fila segue a ordem de chegada da NF ao depósito">Chegada</th><th>Na etapa há</th><th>Observações</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((l) => (
                <tr key={l.id} className={sel.has(l.id) ? "!bg-blue-50" : l.reprovacao ? "bg-red-50 shadow-[inset_4px_0_0_#dc2626]" : l.parcial ? "bg-orange-50/70 shadow-[inset_3px_0_0_#f97316]" : l.sobMedida ? "bg-violet-50/70 shadow-[inset_3px_0_0_#7c3aed]" : ""}>
                  <td><input type="checkbox" aria-label={`Selecionar NF ${l.numero}`} checked={sel.has(l.id)} onChange={() => alternar(l.id)} /></td>
                  <td className="min-w-44">
                    <Link href={linkNota(l.id, volta)} className="font-semibold text-marinha hover:underline">{l.numero}</Link>
                    {l.reprovacao && <span title="A perícia indicou reprovação; aguarda a resolução do Diretor" className="ml-2 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">{l.reprovacao === "tecnica" ? "Reprovação indicada" : "Reprovada na perícia"}</span>}
                    {l.complemento && <span title="Entrega da falta de uma NF recebida a menor: só as quantidades que faltavam" className="ml-2 rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Complemento de falta</span>}
                    {l.parcial && <span title={`NF Parcial: recebida a menor${l.parcialMotivo ? ` — ${l.parcialMotivo}` : ""}`} className="ml-2 rounded bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">NF Parcial</span>}
                    {!!l.pendenciasAdmin?.length && <span title={`Pendências marcadas pelo administrador geral (só ele tramita a NF até serem resolvidas): ${l.pendenciasAdmin.join("; ")}`} className="ml-2 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">⚡ {l.pendenciasAdmin.length} pendência(s) do admin · travada</span>}
                    {l.sobMedida && <span title="Material sob medida" className="ml-2 rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Sob medida</span>}
                    {l.servico && <span title="NF de serviço: Certificado de Prestação de Serviços, assinado só pela Estocagem" className="ml-2 rounded bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">Serviço</span>}
                    <ItensRapidos id={l.id} numero={l.numero} volta={volta} />
                    <BotaoDocumentos notaId={l.id} numero={l.numero} total={l.docs} faltando={l.docsFaltando} />
                    {docsRecebimento && <Link href={`/notas/${l.id}/recebimento${volta ? `?volta=${encodeURIComponent(volta)}` : ""}`} className="ml-2 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:border-marinha hover:text-marinha">TAV / Check-list</Link>}
                    {minutaTav && <a href={`/api/recebimento/minuta/${l.id}`} target="_blank" rel="noopener" title="Minuta do TAV para imprimir e conferir no recebimento (sem valor, não registrada)" className="ml-2 rounded border border-dashed border-slate-300 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:border-marinha hover:text-marinha">Minuta TAV</a>}
                    {laudo && <Link href={`/notas/${l.id}/laudo${volta ? `?volta=${encodeURIComponent(volta)}` : ""}`} className="ml-2 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:border-marinha hover:text-marinha">Parecer</Link>}
                    {l.situacao && <span className="block text-xs text-slate-500">{l.situacao}</span>}
                    {(l.faltaDocs?.length || l.faltaAssinaturas?.length) ? (
                      <span className="mt-1 block max-w-60 whitespace-normal text-[11px] leading-snug text-red-700" title={`Falta até esta etapa: ${l.docsFaltando}`}>
                        {l.faltaDocs?.length ? <><strong>Falta anexar:</strong> {l.faltaDocs.join(", ")}</> : null}
                        {l.faltaDocs?.length && l.faltaAssinaturas?.length ? <br /> : null}
                        {l.faltaAssinaturas?.length ? <><strong>Falta assinar:</strong> {l.faltaAssinaturas.join(", ")}</> : null}
                      </span>
                    ) : null}
                    {mostrarArrecadacao && (
                      <span className={`block text-xs ${l.arrecadada ? "text-emerald-700" : "text-amber-700"}`}>{l.arrecadada ? "Arrecadada" : "Não arrecadada"}</span>
                    )}
                  </td>
                  <td className="min-w-32 max-w-52">{l.empresa}</td>
                  {!mapas && <>
                    <td className="whitespace-nowrap text-right text-[13px] tabular-nums">{l.valor}</td>
                    <td className="whitespace-nowrap">{l.oc}</td>
                    <td className="whitespace-nowrap text-right tabular-nums" title={l.caixas?.detalhe ?? "Sem caixa-padrão no estoque e sem volumes informados na NF"}>
                      {l.caixas ? <><strong className="text-slate-800">{l.caixas.n.toLocaleString("pt-BR")}{l.caixas.parcial ? "+" : ""}</strong>{l.caixas.fonte === "nf" && <span className="block text-[10px] text-slate-400">vol. NF</span>}</> : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="whitespace-nowrap"><CampoIdPa id={l.id} numero={l.numero} valor={l.idPa} editavel={l.editaIdPa} exigido={l.exigeIdPa} /></td>
                  </>}
                  <td className="whitespace-nowrap">
                    {l.recebida}
                    <span className="block text-xs text-slate-500">{l.total} no total</span>
                  </td>
                  <td className="whitespace-nowrap">
                    {l.farol && <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full ${COR[l.farol]}`} />}
                    {l.dias}
                  </td>
                  <td className="min-w-40 max-w-xs text-xs text-slate-600">
                    {l.obs && <span className="line-clamp-2" title={l.obs}>{l.obs}</span>}
                    {l.obsOc && <span className="block text-slate-400">OC: {l.obsOc}</span>}
                    <span className={l.obs || l.obsOc ? "mt-1.5 block" : "block"}><ComentariosNota id={l.id} numero={l.numero} total={l.comentarios} /></span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* barra de ações: compacta, e fixa no rodapé só quando há NF selecionada (assim não cobre a tabela à toa) */}
      <div className={`cartao space-y-2 p-2.5 ${sel.size ? "sticky bottom-3 z-20 shadow-lg ring-1 ring-marinha/20" : ""}`}>
        {reprovando && (
          <div className="grid gap-3 rounded-lg bg-red-50 p-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="rotulo">Reprovada na perícia visual?</span>
              <select className="campo" value={visual} onChange={(e) => setVisual(e.target.value)}>
                <option value="">Selecione…</option><option>Sim</option><option>Não</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="rotulo">Reprovada na perícia laboratorial?</span>
              <select className="campo" value={lab} onChange={(e) => setLab(e.target.value)}>
                <option value="">Selecione…</option><option>Sim</option><option>Não</option><option>Não ocorreu</option>
              </select>
            </label>
            <p className="text-xs text-red-700 sm:col-span-2">Descreva o motivo da reprovação no campo de observação abaixo e confirme.</p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 [&_button]:h-9 [&_button]:px-3 [&_button]:text-sm">
          <label className="min-w-56 flex-1">
            <span className="sr-only">Observação {reprovando ? "(obrigatória)" : "(opcional)"}</span>
            <input className="campo h-9" value={obs} maxLength={2000} onChange={(e) => setObs(e.target.value)}
              placeholder={reprovando ? "Motivo da reprovação (obrigatório)" : `Observação (opcional)${sel.size ? ` · ${sel.size} NF selecionada(s)` : " · selecione as NF na lista"}`} />
          </label>
          {reprovando ? (
            <>
              <button className="botao-sec" onClick={() => setReprovando(false)} disabled={pendente}>Cancelar</button>
              <button className="botao !bg-red-600 hover:!bg-red-700" onClick={() => executar("reprovar")} disabled={pendente || !sel.size || !obs.trim() || !visual || !lab}>
                Confirmar reprovação
              </button>
            </>
          ) : (
            botoes.map((b) => (
              <button
                key={b.acao}
                className={b.estilo === "perigo" ? "botao-perigo" : b.estilo === "sec" ? "botao-sec" : "botao"}
                onClick={() => executar(b.acao)}
                disabled={pendente || !sel.size}
              >
                {pendente ? "Aguarde…" : b.rotulo}
              </button>
            ))
          )}
          {reclassificar && !reprovando && (
            <button className="botao-sec" onClick={reclassificarSel} disabled={pendente || !sel.size}
              title="Somente o administrador geral: muda o registro de trâmite (NF ↔ Mapa de devolução), mantendo a etapa e o histórico.">
              {reclassificar === "mapa" ? "É Mapa de devolução" : "É NF"}
            </button>
          )}
          {finalizarAdmin && !reprovando && (
            <button className="botao-perigo" onClick={finalizarDireto} disabled={pendente || !sel.size}
              title="Somente o administrador geral: finaliza as NF selecionadas sem exigir documentos, assinaturas nem pacote final (NF do trâmite antigo, com os documentos nas pastas da rede). A observação ao lado vira o motivo no histórico.">
              Finalizar (trâmite antigo)
            </button>
          )}
        </div>
        {retorno && (
          <div className="text-sm" role="status">
            {retorno.feitas > 0 && <p className="text-emerald-700">{retorno.feitas} {mapas ? "mapa(s)" : "NF"} atualizada(s) com sucesso.</p>}
            {retorno.erros.map((e, i) => <p key={i} className="text-red-700">{e}</p>)}
          </div>
        )}
      </div>
    </div>
  );
}
