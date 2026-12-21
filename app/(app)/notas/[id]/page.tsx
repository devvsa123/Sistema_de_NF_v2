import Link from "next/link";
import { descreverMotivo } from "@/lib/tipo-nf";
import { notFound } from "next/navigation";
import { ehInterno, exigirUsuario, podeCadastrar } from "@/lib/auth";
import { acoesPermitidas, etapasAtivas, prazoReprovada, vizinhos, type Acao, podeEditarIdPa } from "@/lib/fluxo";
import { eventosDaNota, obterNota, type Evento } from "@/lib/notas";
import { cnpj, data, dataHora, destinoVolta, dias, moeda, numero, TIPO_EVENTO } from "@/lib/format";
import { Farol, Selo } from "@/components/ui";
import { BotaoVoltar } from "@/components/BotaoVoltar";
import { AcoesNota } from "@/components/AcoesNota";
import { FormAcao } from "@/components/FormAcao";
import { FormObservacao } from "@/components/FormObservacao";
import { DocumentosNota } from "@/components/DocumentosNota";
import { podeEscolherModalidade } from "@/lib/documentos";
import { PacoteFinal } from "@/components/PacoteFinal";
import { PrioridadesNota } from "@/components/Prioridades";
import { EntregaFalta } from "@/components/EntregaFalta";
import { liberacoesPorPrioridade, prioridadesDaNota } from "@/lib/prioridades";
import { previsaoDaNota } from "@/lib/previsao";
import { sql } from "@/lib/db";
import { AmostragemPericia } from "@/components/AmostragemPericia";
import { exigePacoteFinal } from "@/lib/pacote";
import { podeAcertarCertificado } from "@/lib/certificado";
import { AssinarToken } from "@/components/AssinarToken";
import type { BotaoFila } from "@/components/FilaTabela";
import { acaoEditarNota } from "@/app/acoes/notas";
import { AjusteCaminho, FormAjusteCaminho, PassoAjuste } from "@/components/AjusteCaminho";
import { AlternarItens } from "@/components/AlternarItens";
import { laudosDaNota, podeEmitirLaudo } from "@/lib/laudo";
import { docsDaNota, numeroTav, podeEmitirRecebimento, podeMinutaTav } from "@/lib/recebimento";
import { AlocacaoWms, ItensEstoque } from "@/components/ItensEstoque";

const TIPO = TIPO_EVENTO;

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === "" || children === false) return null;
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{rotulo}</dt>
      <dd className="mt-0.5 break-words text-sm text-slate-800">{children}</dd>
    </div>
  );
}

/** “cerca de 5,1 dias” (ou “menos de 1 dia”). */
const cerca = (d: number) => (d < 1 ? "menos de 1 dia" : `cerca de ${dias(d)}`);

/** Para o administrador, o caminho da tramitação aceita ajustes: clicar na etapa e justificar. */
function Caminho({ admin, children }: { admin: boolean; children: React.ReactNode }) {
  return admin ? <AjusteCaminho>{children}</AjusteCaminho> : <>{children}</>;
}

export default async function DetalheNota({ params, searchParams }: PageProps<"/notas/[id]">) {
  const u = await exigirUsuario();
  const nota = await obterNota(u, Number((await params).id));
  if (!nota) notFound();
  const volta = destinoVolta((await searchParams).volta);
  const interno = ehInterno(u);
  const mapa = nota.categoria === "mapa"; // Mapa de devolução: trâmite próprio, sem as exigências de documentos das NF
  const [eventos, etapas, prazoReprov, laudos, docsReceb] = await Promise.all([interno ? eventosDaNota(nota.id) : Promise.resolve([] as Evento[]), etapasAtivas(), prazoReprovada(), interno ? laudosDaNota(nota.id) : [], interno ? docsDaNota(nota.id) : []]);
  const perito = podeEmitirLaudo(u, etapas);
  // posição na fila (PEPS) e previsão de saída do setor e de finalização do trâmite
  const previsao = interno && !mapa ? await previsaoDaNota(nota.id) : null;
  // entrega agendada pelo fornecedor (código, conversa e documentos da conferência prévia)
  const [agendada] = await sql<{ id: number; codigo: string; mensagens: number }[]>`
    select a.id, a.codigo, (select count(*)::int from agendamento_eventos m where m.agendamento_id = a.id and m.mensagem) as mensagens
    from agendamentos a where a.nota_id = ${nota.id} order by a.id desc limit 1`;
  // prioridade de documento aberta para o setor do usuário: volta a poder emitir/anexar/substituir os documentos pedidos
  const liberacao = interno && !mapa ? await liberacoesPorPrioridade(u, nota.id) : { etapas: [], tipos: [], pedidos: [] };
  const recebedor = !mapa && podeEmitirRecebimento(u, etapas, nota, liberacao.etapas);
  const minuta = !mapa && podeMinutaTav(u, etapas, nota);

  // Tempo em cada etapa, a partir do histórico de movimentações
  const movs = eventos.filter((e) => e.movimento);
  const fimGeral = nota.concluida_em ? new Date(nota.concluida_em) : new Date();
  const porEtapa = new Map<number, { dias: number; entrada: Date; saida: Date | null }>();
  movs.forEach((m, i) => {
    if (m.para_status !== "em_tramite" || !m.para_etapa_id) return;
    const saida = movs[i + 1] ? new Date(movs[i + 1].criado_em) : null;
    const d = ((saida ?? fimGeral).getTime() - new Date(m.criado_em).getTime()) / 864e5;
    const atual = porEtapa.get(m.para_etapa_id);
    porEtapa.set(m.para_etapa_id, { dias: (atual?.dias ?? 0) + d, entrada: atual?.entrada ?? new Date(m.criado_em), saida });
  });

  const permitidas = acoesPermitidas(u, nota, etapas);
  const { anterior, proxima, atual: etapaAtual } = vizinhos(etapas, nota.etapa_id);
  // última etapa: pacote final (documentos assinados + histórico) antes de finalizar
  const pacoteFinal = interno && !mapa && nota.status === "em_tramite" && !!etapaAtual && !proxima
    && (u.papel === "admin" || (u.papel === "interno" && u.etapas.includes(etapaAtual.id)));
  const ROTULOS: Record<Acao, BotaoFila> = {
    retornar: { acao: "retornar", rotulo: `← Devolver para ${anterior?.nome}`, estilo: "sec" },
    reprovar: { acao: "reprovar", rotulo: "Reprovar", estilo: "perigo" },
    arrecadar: { acao: "arrecadar", rotulo: "Marcar como arrecadada", estilo: "sec" },
    avancar: { acao: "avancar", rotulo: proxima ? `Enviar para ${proxima.nome} →` : "Finalizar ✓" },
    reabrir: { acao: "reabrir", rotulo: `← Voltar para ${nota.etapa_nome}`, estilo: "sec" },
    retirar: { acao: "retirar", rotulo: "Retirada pelo fornecedor" },
    armazenar: { acao: "armazenar", rotulo: "Marcar como armazenada", estilo: "sec" },
  };
  // pendências marcadas pelo administrador geral: enquanto abertas, só ele tramita a NF
  const travas = interno && !mapa ? (await prioridadesDaNota(nota.id)).filter((p) => !p.resolvido_em) : [];
  const travada = travas.length > 0 && u.papel !== "admin";
  const MOVIMENTO: Acao[] = ["retornar", "reabrir", "reprovar", "retirar", "avancar"];
  // reprovação parcial na perícia: itens separados (com a justificativa do perito) e o outro registro da mesma NF
  type ItemRep = { n: number; descricao: string; qtd: number; un: string; resultado: string; obs: string };
  const [repInfo] = !mapa && interno ? await sql<{ itens_reprovados: ItemRep[] | null }[]>`select itens_reprovados from notas where id = ${nota.id}` : [];
  const partesReprovadas = !mapa && interno && nota.reprovacao_parcial ? await sql<{ id: number; status: string }[]>`select id, status from notas where reprovacao_parcial_de = ${nota.id} order by id` : [];
  const itensRep = (repInfo?.itens_reprovados ?? []).filter((i) => i.resultado === "Reprovado");
  const itensParecer = (laudos[0]?.dados.formulario.itens ?? []) as ItemRep[];
  const repParecer = itensParecer.filter((i) => i.resultado === "Reprovado");
  const avisoParcial = !nota.reprovacao_parcial && repParecer.length && repParecer.length < itensParecer.length
    ? `Reprovação PARCIAL (parecer): ${repParecer.length} de ${itensParecer.length} item(ns) reprovado(s) — ${repParecer.map((i) => `item ${i.n} – ${i.descricao}`).join("; ")}. Escolha abaixo se reprova só esses itens ou a NF inteira.`
    : "";
  const botoes = (["retornar", "reabrir", "reprovar", "arrecadar", "armazenar", "retirar", "avancar"] as Acao[])
    .filter((a) => permitidas.includes(a) && !(travada && MOVIMENTO.includes(a))).map((a) => ROTULOS[a]);
  const podiaTramitar = permitidas.some((a) => MOVIMENTO.includes(a));
  const d = nota.dados?.emit ? nota.dados : null; // só exibe os dados da NF-e quando estão completos
  const itens = nota.itens ?? [];
  const historico = interno ? eventos : movs;
  // comentários dos usuários (e as confirmações de ciente), do mais recente para o mais antigo
  const comentarios = eventos.filter((e) => e.comentario || e.tipo === "ciente").reverse();
  const emAberto = nota.status === "em_tramite" || nota.status === "reprovada";

  return (
    <div className="space-y-4">
      <BotaoVoltar href={volta?.href ?? (mapa ? "/mapas" : "/notas")}>{volta?.rotulo ?? (mapa ? "Mapas de devolução" : "Notas fiscais")}</BotaoVoltar>

      <div className="cartao p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-800">{mapa ? `Mapa de devolução nº ${nota.numero}` : <>NF {nota.numero}{nota.serie ? <span className="text-base font-medium text-slate-400"> / série {nota.serie}</span> : null}</>}</h1>
              {mapa && <span className="rounded-full bg-teal-600 px-2.5 py-0.5 text-xs font-bold uppercase text-white">Mapa de devolução</span>}
              {nota.complemento_de && <span className="rounded-full bg-orange-600 px-2.5 py-0.5 text-xs font-bold uppercase text-white">Complemento de falta</span>}
              <Selo nota={nota} paraEmpresa={!interno} />
              {interno && nota.status === "em_tramite" && nota.indicacao_reprovacao && <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-bold uppercase text-white">{nota.indicacao_reprovacao === "tecnica" ? "Reprovação indicada pela Técnica" : "Reprovada na perícia — aguarda resolução do Diretor"}</span>}
              {interno && nota.parcial && <span title={nota.parcial_motivo ?? undefined} className="rounded-full bg-orange-500 px-2.5 py-0.5 text-xs font-bold uppercase text-white">{nota.reprovacao_parcial ? "NF Parcial — itens reprovados na perícia" : "NF Parcial — recebida a menor"}</span>}
              {nota.reprovacao_parcial_de && <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-bold uppercase text-white">Reprovada parcialmente</span>}
              {nota.sob_medida && <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-700 ring-1 ring-inset ring-violet-200">Sob medida</span>}
              {interno && !mapa && <span title={descreverMotivo(nota.tipo_nf_motivo) || undefined} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${nota.tipo_nf === "servico" ? "bg-teal-50 text-teal-800 ring-teal-200" : "bg-slate-50 text-slate-600 ring-slate-200"}`}>NF de {nota.tipo_nf === "servico" ? "serviço" : "material"}</span>}
            </div>
            <p className="mt-1 text-slate-700">{mapa ? <>CAM: {nota.emit_nome}</> : <>{nota.emit_nome} <span className="text-sm text-slate-400">· {cnpj(nota.emit_cnpj)}</span></>}</p>
          </div>
          <div className="text-right">
            {!mapa && <p className="text-2xl font-bold text-marinha">{moeda(nota.valor)}</p>}
            {nota.tem_xml && <a href={`/api/notas/${nota.id}/xml`} className="text-sm font-medium text-marinha hover:underline">Baixar XML</a>}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 md:grid-cols-4 lg:grid-cols-6">
          <Campo rotulo="OC">{nota.oc}</Campo>
          <Campo rotulo="Empenho">{nota.empenho}</Campo>
          <Campo rotulo="Emissão">{nota.data_emissao && data(nota.data_emissao)}</Campo>
          <Campo rotulo="Recebida em">{data(nota.recebida_em)}</Campo>
          {interno && <Campo rotulo={emAberto ? "Tempo em trâmite" : "Tempo total"}>{dias(nota.dias_total)}</Campo>}
          {interno && <Campo rotulo="Concluída em">{nota.concluida_em && data(nota.concluida_em)}</Campo>}
          {interno && <Campo rotulo="Arrecadada em">{nota.arrecadada_em && data(nota.arrecadada_em)}</Campo>}
          {interno && <Campo rotulo="Armazenada em">{nota.armazenada_em && data(nota.armazenada_em)}</Campo>}
          {interno && nota.status === "reprovada" && <Campo rotulo="Perícia visual">{nota.reprov_visual}</Campo>}
          {interno && nota.status === "reprovada" && <Campo rotulo="Perícia laboratorial">{nota.reprov_laboratorial}</Campo>}
        </dl>
        {previsao && (
          <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/60 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-sky-800">Posição na fila (PEPS) e previsão</p>
            <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div>
                <p className="text-[11px] text-slate-500">Na fila de {previsao.etapa}</p>
                <p className="text-lg font-bold text-slate-900">{previsao.fila.posicao}º <span className="text-sm font-normal text-slate-500">de {previsao.fila.total}</span></p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">No ranking geral (em trâmite)</p>
                <p className="text-lg font-bold text-slate-900">{previsao.geral.posicao}º <span className="text-sm font-normal text-slate-500">de {previsao.geral.total}</span></p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Previsão de saída de {previsao.etapa}</p>
                <p className="text-lg font-bold text-slate-900">{data(previsao.setor.data)} <span className="block text-xs font-normal text-slate-500">{cerca(previsao.setor.dias)}</span></p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Previsão de finalização do trâmite</p>
                <p className="text-lg font-bold text-slate-900">{data(previsao.tramite.data)} <span className="block text-xs font-normal text-slate-500">{cerca(previsao.tramite.dias)}</span></p>
              </div>
            </div>
            <details className="mt-2 text-xs text-slate-600">
              <summary className="cursor-pointer font-medium text-sky-800">Como a previsão foi calculada</summary>
              <p className="mt-1">{previsao.etapa}: {previsao.setor.base}{previsao.setor.vazaoSemana !== null ? ` (cerca de ${numero(previsao.setor.vazaoSemana, 1)} NF por semana)` : ""}.</p>
              <ul className="mt-1 space-y-0.5">
                {previsao.tramite.etapas.map((e) => <li key={e.nome}>• {e.nome}: {cerca(e.dias)} <span className="text-slate-400">({e.base})</span></li>)}
              </ul>
              <p className="mt-1 text-slate-500">Estimativa em dias corridos, pela ordem de chegada ao depósito. Muda com novas NF, devoluções, reprovações e o ritmo de cada setor.</p>
            </details>
          </div>
        )}
        {nota.chave && <p className="mt-3 break-all font-mono text-xs text-slate-400">Chave: {nota.chave}</p>}
        {nota.complemento_de && (
          <p className="mt-3 rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-900 ring-1 ring-orange-200">
            📦 <strong>Complemento de falta:</strong> este trâmite é a entrega do que faltou na <Link href={`/notas/${nota.complemento_de}#falta`} className="font-semibold underline">NF {nota.numero} original</Link>. Os itens são as quantidades que faltaram (ou todos os itens da NF, quando a falta não foi registrada no Check-list).
          </p>
        )}
        {interno && itensRep.length > 0 && (
          <div className={`mt-3 rounded-lg px-3 py-2 text-sm ring-1 ${nota.reprovacao_parcial_de ? "bg-red-50 text-red-900 ring-red-200" : "bg-orange-50 text-orange-900 ring-orange-200"}`}>
            {nota.reprovacao_parcial_de ? (
              <p>⛔ <strong>NF reprovada parcialmente:</strong> este registro tem só os itens da NF {nota.numero} reprovados na perícia, aguardando a retirada pelo fornecedor. Os itens aprovados seguem no trâmite na <Link href={`/notas/${nota.reprovacao_parcial_de}`} className="font-semibold underline">NF {nota.numero} (parcial)</Link>.</p>
            ) : (
              <p>✂️ <strong>NF parcial por reprovação na perícia:</strong> os itens abaixo foram reprovados e separados{partesReprovadas.length ? <> no <Link href={`/notas/${partesReprovadas[0].id}`} className="font-semibold underline">registro da NF reprovada parcialmente</Link> ({partesReprovadas[0].status === "reprovada" ? "aguardando retirada" : partesReprovadas[0].status})</> : null}. Esta NF segue no trâmite só com os itens aprovados.</p>
            )}
            <ul className="mt-1 list-disc pl-5">
              {itensRep.map((i) => <li key={i.n}><strong>Item {i.n}</strong> – {i.descricao} ({Number(i.qtd).toLocaleString("pt-BR")} {i.un}){i.obs ? <>: <em>{i.obs}</em></> : null}</li>)}
            </ul>
          </div>
        )}
        {nota.status === "aguardando_entrega" && (
          <p className="mt-3 rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900 ring-1 ring-violet-200">
            📦 <strong>Aguardando entrega</strong>{nota.previsao_entrega ? <> · previsão: <strong>{nota.previsao_entrega.split("-").reverse().join("/")}</strong></> : null}.
            A NF entra no Pré Recebimento quando o Depósito confirmar a chegada.
          </p>
        )}
        {agendada && (
          <p className="mt-2 text-sm text-slate-600">
            📦 Entrega agendada · código <Link href={`/agendamentos/${agendada.id}`} className="font-mono font-semibold text-marinha hover:underline">{agendada.codigo}</Link>
            {" · "}<Link href={`/agendamentos/${agendada.id}#conversa`} className="text-marinha hover:underline">💬 conversa com {u.papel === "empresa" ? "o Depósito" : "o fornecedor"}{agendada.mensagens ? ` (${agendada.mensagens})` : ""}</Link>
          </p>
        )}
        {interno && nota.obs_oc && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><strong>Observações da OC:</strong> {nota.obs_oc}</p>}
      </div>

      {/* Caminho da tramitação (só para os usuários internos: o fornecedor vê apenas a situação atual e a última movimentação) */}
      {interno && <Caminho admin={u.papel === "admin"}><div className="cartao p-5" id="caminho">
        <h2 className="mb-4 text-[15px] font-semibold text-slate-900">Caminho da tramitação</h2>
        <div className="-mx-1 overflow-x-auto px-1 pb-1 pt-1">
        <ol className="flex min-w-max items-start">
          {etapas.map((e, i) => {
            const p = porEtapa.get(e.id);
            const atual = emAberto && nota.etapa_id === e.id;
            const reprovadaAqui = atual && nota.status === "reprovada";
            // fornecedor não recebe o histórico: as etapas anteriores à atual contam como concluídas
            const posAtual = etapas.findIndex((x) => x.id === nota.etapa_id);
            const passou = interno ? !!p : nota.status === "finalizada" || (posAtual >= 0 && i <= posAtual);
            const feito = passou && !atual;
            return (
              <li key={e.id} className="flex items-start">
                {i > 0 && <span className={`mt-4 h-0.5 w-8 sm:w-12 ${passou ? "bg-marinha" : "bg-slate-200"}`} />}
                <PassoAjuste valor={`etapa:${e.id}`} nome={e.nome} atual={atual && nota.status === "em_tramite"}>
                <div className="flex w-28 flex-col items-center text-center">
                  <span className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${
                    reprovadaAqui ? "bg-red-600 text-white" : atual ? "bg-marinha text-white ring-4 ring-marinha/20" : feito ? "bg-marinha/90 text-white" : "bg-slate-200 text-slate-500"}`}>
                    {reprovadaAqui ? "✕" : feito ? "✓" : i + 1}
                  </span>
                  <span className={`mt-1.5 text-xs font-semibold ${atual ? "text-marinha" : "text-slate-700"}`}>{e.nome}</span>
                  {interno && p && <span className="text-[11px] text-slate-500">{data(p.entrada)}</span>}
                  {interno && p && (
                    <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-500">
                      {interno && <Farol dias={p.dias} prazo={e.prazo_dias} />} {dias(p.dias)}
                    </span>
                  )}
                </div>
                </PassoAjuste>
              </li>
            );
          })}
          <li className="flex items-start">
            <span className={`mt-4 h-0.5 w-8 sm:w-12 ${nota.status === "finalizada" ? "bg-emerald-500" : "bg-slate-200"}`} />
            <PassoAjuste valor="finalizada" nome="Finalizada" atual={nota.status === "finalizada"}>
            <div className="flex w-28 flex-col items-center text-center">
              <span className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${nota.status === "finalizada" ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-500"}`}>✓</span>
              <span className="mt-1.5 text-xs font-semibold text-slate-700">{interno ? "Finalizada" : "Enviada para o COMRJ"}</span>
              {interno && nota.status === "finalizada" && <span className="text-[11px] text-slate-500">{data(nota.concluida_em)}</span>}
            </div>
            </PassoAjuste>
          </li>
        </ol>
        </div>
        {u.papel === "admin" && <FormAjusteCaminho notaId={nota.id} extras={[
          ...(nota.status === "em_tramite" ? [{ valor: "nao_recebida", nome: "Não recebida (volta a Aguardando entrega)" }] : []),
          ...(nota.status !== "retirada" ? [{ valor: "retirada", nome: "Retirada pelo fornecedor" }] : []),
          ...(nota.status !== "arquivada" ? [{ valor: "arquivada", nome: "Arquivada" }] : []),
        ]} />}
        {nota.status === "reprovada" && interno && (
          <p className="mt-4 text-sm text-red-700">
            Reprovada há {dias(nota.dias_etapa)} (prazo para retirada: {prazoReprov} dias).
          </p>
        )}
      </div></Caminho>}

      {(botoes.length > 0 || (travada && podiaTramitar)) && (
        <div className="cartao border-marinha/30 p-5">
          <h2 className="mb-3 text-[15px] font-semibold text-slate-900">Tramitar</h2>
          {travas.length > 0 && (
            <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200">
              ⚡ {travada
                ? <>Esta NF tem <strong>{travas.length} pendência(s) marcada(s) pelo administrador geral</strong>. Enquanto não forem resolvidas, só o administrador pode tramitá-la. Veja em <a href="#prioridades" className="font-semibold underline">Prioridades do administrador</a>.</>
                : <>Há {travas.length} pendência(s) aberta(s): os setores não tramitam esta NF até serem resolvidas, mas você, como administrador geral, pode tramitar.</>}
            </p>
          )}
          {botoes.length > 0 && <AcoesNota id={nota.id} etapaId={nota.etapa_id} botoes={botoes} avisoReprovacao={avisoParcial} />}
        </div>
      )}

      {interno && !mapa && <EntregaFalta nota={nota} u={u} />}
      {interno && !mapa && <PrioridadesNota nota={nota} admin={u.papel === "admin"} />}
      {pacoteFinal && <PacoteFinal notaId={nota.id} numero={nota.numero} empresa={nota.emit_nome} obrigatorio={await exigePacoteFinal()} admin={u.papel === "admin"} />}
      {interno && <DocumentosNota nota={nota} podeAnexar={u.papel === "admin" || (u.papel === "interno" && nota.status !== "finalizada")} ehAdmin={u.papel === "admin"} usuarioId={u.id} escolheModalidade={podeEscolherModalidade(u, etapas)} liberacao={liberacao}
        acertaCertificado={!mapa && await podeAcertarCertificado(u)} />}

      {(recebedor || docsReceb.length > 0) && (
        <div className="cartao flex flex-wrap items-start justify-between gap-4 p-5">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900">Documentos do Recebimento</h2>
            {docsReceb.length === 0 ? <p className="mt-1 text-sm text-slate-500">Nenhum TAV ou Check-list emitido para esta NF.</p> : (
              <ul className="mt-2 space-y-1 text-sm">
                {docsReceb.map((r) => (
                  <li key={r.id}>
                    {r.doc === "checklist" ? "Check-list" : r.doc === "tav" ? "TAV" : "TAV e Check-list"} · TAV nº <strong>{numeroTav(r.numero_tav, r.ano)}</strong>
                    <span className="text-slate-500"> · {dataHora(r.criado_em)}{r.por ? ` · ${r.por}` : ""} · </span>
                    {r.doc !== "checklist" && <><AssinarToken registroId={r.id} doc="tav" rotulo="Assinar TAV com token" compacto /> · </>}
                    {r.doc !== "checklist" && <a href={`/api/recebimento/${r.id}?doc=tav`} className="font-medium text-marinha hover:underline">TAV em PDF</a>}
                    {r.doc === "ambos" && <span className="text-slate-300"> | </span>}
                    {r.doc !== "tav" && <><AssinarToken registroId={r.id} doc="checklist" rotulo="Assinar Check-list com token" compacto /> · </>}
                    {r.doc !== "tav" && <a href={`/api/recebimento/${r.id}?doc=checklist`} className="font-medium text-marinha hover:underline">Check-list em PDF</a>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {recebedor && (
            <div className="flex flex-wrap gap-2">
              {minuta && <a href={`/api/recebimento/minuta/${nota.id}`} target="_blank" rel="noopener" className="botao-sec" title="Só para imprimir e conferir no recebimento: não tem número, não é registrada e não segue no trâmite">Imprimir minuta do TAV</a>}
              <Link href={`/notas/${nota.id}/recebimento${volta ? `?volta=${encodeURIComponent(volta.href)}` : ""}#tav`} className="botao">Emitir TAV</Link>
              <Link href={`/notas/${nota.id}/recebimento${volta ? `?volta=${encodeURIComponent(volta.href)}` : ""}#checklist`} className="botao">Emitir Check-list</Link>
            </div>
          )}
        </div>
      )}

      {/* amostragem da perícia: aberta para quem é da Perícia com a NF na etapa dela; recolhida para os demais */}
      {interno && <AmostragemPericia nota={nota} aberto={perito && /per[ií]cia/i.test(`${etapaAtual?.nome ?? ""} ${etapaAtual?.setor ?? ""}`)} />}

      {!mapa && (perito || laudos.length > 0) && (
        <div className="cartao flex flex-wrap items-start justify-between gap-4 p-5">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900">Parecer da Divisão Técnica</h2>
            {laudos.length === 0 ? <p className="mt-1 text-sm text-slate-500">Nenhum parecer emitido para esta NF.</p> : (
              <ul className="mt-2 space-y-1 text-sm">
                {laudos.map((l) => (
                  <li key={l.id}>
                    <a href={`/api/laudos/${l.id}`} className="font-medium text-marinha hover:underline">Parecer nº {l.protocolo || "—"} (Word)</a>
                    <span className="text-slate-500"> · {dataHora(l.criado_em)}{l.por ? ` · ${l.por}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {perito && <Link href={`/notas/${nota.id}/laudo${volta ? `?volta=${encodeURIComponent(volta.href)}` : ""}`} className="botao">{laudos.length ? "Refazer parecer" : "Emitir Parecer da Divisão Técnica"}</Link>}
        </div>
      )}

      {d && (
        <div className="cartao p-5">
          <h2 className="mb-4 text-[15px] font-semibold text-slate-900">Dados da NF-e{nota.fonte === "pdf" && <span className="ml-2 font-normal normal-case text-slate-400">lidos do PDF da consulta no Portal da NF-e</span>}{nota.fonte === "danfe" && <span className="ml-2 font-normal normal-case text-slate-400">lidos do PDF da DANFE</span>}</h2>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Campo rotulo="Natureza da operação">{nota.natureza}</Campo>
            <Campo rotulo="Protocolo de autorização">{d.protocolo && `${d.protocolo}${d.autorizadaEm ? " · " + dataHora(d.autorizadaEm) : ""}`}</Campo>
            <Campo rotulo="Emitente">{[d.emit.fantasia, d.emit.municipio && `${d.emit.municipio}/${d.emit.uf}`, d.emit.fone].filter(Boolean).join(" · ")}</Campo>
            <Campo rotulo="Destinatário">{d.dest.nome && `${d.dest.nome}${d.dest.doc ? " · " + cnpj(d.dest.doc) : ""}`}</Campo>
            <Campo rotulo="Pedido / contrato">{[d.pedido, d.contrato].filter(Boolean).join(" · ")}</Campo>
            <Campo rotulo="Valor dos produtos">{moeda(d.totais.vProd)}</Campo>
            <Campo rotulo="Frete">{d.totais.vFrete ? moeda(d.totais.vFrete) : null}</Campo>
            <Campo rotulo="Desconto">{d.totais.vDesc ? moeda(d.totais.vDesc) : null}</Campo>
            <Campo rotulo="IPI">{d.totais.vIPI ? moeda(d.totais.vIPI) : null}</Campo>
            <Campo rotulo="ICMS">{d.totais.vICMS ? moeda(d.totais.vICMS) : null}</Campo>
            <Campo rotulo="Frete por conta">{d.transp.modFrete}</Campo>
            <Campo rotulo="Transportadora">{d.transp.transportadora}</Campo>
            <Campo rotulo="Volumes">
              {d.transp.volumes.map((v) => [v.qVol && `${v.qVol} ${v.esp || "vol."}`, v.pesoB && `${numero(v.pesoB, 2)} kg bruto`].filter(Boolean).join(" · ")).filter(Boolean).join(" | ")}
            </Campo>
            <Campo rotulo="Duplicatas">
              {d.duplicatas.map((x) => `${x.nDup ?? ""} ${x.dVenc ? "venc. " + x.dVenc.split("-").reverse().join("/") : ""} ${moeda(x.vDup)}`).join(" | ")}
            </Campo>
          </dl>
          {d.infCpl && (
            <div className="mt-4 border-t border-slate-100 pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Informações complementares</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{d.infCpl}</p>
            </div>
          )}
        </div>
      )}

      {/* tabelas de itens recolhidas: um botão mostra os itens da NF, outro os itens × estoque (PI) */}
      {itens.length > 0 && (
        <AlternarItens qtd={itens.length} estoque={interno ? <ItensEstoque nota={nota} podeCorrigir={u.papel === "admin" || u.papel === "interno"} /> : null} nf={
        <div className="cartao overflow-x-auto">
          <h2 className="px-5 pt-5 text-[15px] font-semibold text-slate-900">Itens da NF ({itens.length})</h2>
          <table className="tabela mt-3">
            <thead>
              <tr><th>#</th><th>Código</th><th>Descrição</th><th>NCM</th><th>CFOP</th><th className="text-right">Qtd.</th><th>Un.</th><th className="text-right">Vl. unitário</th><th className="text-right">Vl. total</th></tr>
            </thead>
            <tbody>
              {itens.map((i) => (
                <tr key={i.n}>
                  <td>{i.n}</td>
                  <td className="whitespace-nowrap">{i.codigo}</td>
                  <td className="min-w-72"><span className="font-medium">{i.descricao}</span>{i.infAd && <span className="mt-0.5 block whitespace-pre-wrap text-xs leading-relaxed text-slate-600">{i.infAd}</span>}</td>
                  <td>{i.ncm}</td>
                  <td>{i.cfop}</td>
                  <td className="text-right tabular-nums">{numero(i.qtd, Number.isInteger(i.qtd) ? 0 : 2)}</td>
                  <td>{i.un}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{moeda(i.vUnit)}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{moeda(i.vTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        } />
      )}
      {interno && <AlocacaoWms nota={nota} podeEditar={podeEditarIdPa(u, etapas, nota)} />}

      {!nota.fonte && podeCadastrar(u) && (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 text-sm text-slate-600">
          Esta NF ainda não tem os dados da NF-e. {nota.chave && /^\d{44}$/.test(nota.chave)
            ? <>Envie o PDF da DANFE ou o XML em <Link href="/notas/nova" className="font-medium text-marinha hover:underline">Cadastrar NF</Link> — ele será anexado automaticamente pela chave de acesso.</>
            : "Como foi cadastrada sem chave de acesso, o arquivo não pode ser associado automaticamente."}
        </p>
      )}

      {!interno && (
        <div className="cartao grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Situação atual</p>
            <p className="mt-1"><Selo nota={nota} paraEmpresa /></p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Última movimentação</p>
            <p className="mt-1 text-sm font-medium text-slate-800">{data(nota.etapa_desde)}</p>
          </div>
        </div>
      )}

      {interno && <div className="grid gap-4 lg:grid-cols-3">
        <div className="cartao p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-slate-900">Comentários <span className="font-normal text-slate-400">({comentarios.length})</span></h2>
            <span className="text-xs text-slate-500">Escritos pelos usuários. As mensagens automáticas do sistema ficam no histórico, abaixo.</span>
          </div>
          {comentarios.length === 0 ? <p className="text-sm text-slate-500">Nenhum comentário ainda.</p> : (
            <ul className="space-y-3">
              {comentarios.map((e) => (
                <li key={e.id} className={`rounded-xl border px-4 py-3 ${e.tipo === "ciente" ? "border-emerald-100 bg-emerald-50/50" : "border-slate-200 bg-slate-50/60"}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">{e.usuario_nome ?? "—"}
                      {!(e.tipo === "observacao" || e.tipo === "ciente") && <span className="ml-2 rounded bg-marinha/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-marinha">
                        {e.movimento ? (e.de_nome ? `${e.de_nome} → ${e.para_nome}` : e.para_nome) : TIPO[e.tipo] ?? e.tipo}</span>}
                    </p>
                    <span className="text-xs text-slate-400">{dataHora(e.criado_em)}</span>
                  </div>
                  {e.marcados && <p className="mt-1 inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">Para: {e.marcados}</p>}
                  {e.texto && <p className={`mt-1 whitespace-pre-wrap text-sm ${e.tipo === "ciente" ? "text-emerald-800" : "text-slate-800"}`}>{e.tipo === "ciente" ? "✔ " : ""}{e.texto}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>

        {(u.papel === "admin" || u.papel === "interno") && (
          <div className="space-y-4">
            <div className="cartao p-5">
              <h2 className="mb-3 text-[15px] font-semibold text-slate-900">Novo comentário</h2>
              <FormObservacao id={nota.id} />
            </div>

            {podeCadastrar(u) && (
              <details className="cartao p-5">
                <summary className="cursor-pointer text-[15px] font-semibold text-slate-900">Editar OC, tipo da NF e observações</summary>
                <FormAcao acao={acaoEditarNota} botao="Salvar" className="mt-3 space-y-3">
                  <input type="hidden" name="id" value={nota.id} />
                  <label className="block"><span className="rotulo">OC *</span><input name="oc" defaultValue={nota.oc ?? ""} className="campo" maxLength={60} required /></label>
                  <label className="block"><span className="rotulo">Observações da OC</span><textarea name="obs_oc" defaultValue={nota.obs_oc ?? ""} className="campo" rows={3} /></label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="sob_medida" defaultChecked={nota.sob_medida} /> Material sob medida</label>
                  <label className="block"><span className="rotulo">Tipo da NF</span>
                    <select name="tipo_nf" defaultValue={nota.tipo_nf} className="campo">
                      <option value="material">Material — Certificado de Recebimento de Bens</option>
                      <option value="servico">Serviço — Certificado de Prestação de Serviços (assina só a Estocagem)</option>
                    </select>
                    <span className="mt-1 block text-xs text-slate-500">{nota.tipo_nf_motivo ? `${descreverMotivo(nota.tipo_nf_motivo)}. ` : ""}Vale para o PDF da NF anexado depois da troca. Para trocar o certificado do PDF já anexado, use “Acertar o certificado da NF” no quadro Documentos da NF.</span></label>
                </FormAcao>
              </details>
            )}

          </div>
        )}
      </div>}

      {interno && (
        <details className="cartao group p-5">
          <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <span className="text-[15px] font-semibold text-slate-900">Histórico do sistema <span className="font-normal text-slate-400">(auditoria · {historico.length} registros)</span></span>
            <span className="text-xs font-medium text-marinha group-open:hidden">Mostrar</span>
          </summary>
          <p className="mt-1 text-xs text-slate-500">Tudo o que aconteceu com a NF, em ordem: tramitações, documentos, assinaturas, pareceres e alterações (gerados pelo sistema) e os comentários.</p>
          <ol className="mt-4 space-y-3 border-l-2 border-slate-200 pl-4">
            {historico.map((e) => (
              <li key={e.id} className="relative">
                <span className={`absolute -left-[23px] top-1.5 h-2.5 w-2.5 rounded-full ${e.tipo === "reprovacao" ? "bg-red-500" : e.movimento ? "bg-marinha" : e.comentario ? "bg-amber-400" : "bg-slate-300"}`} />
                <p className="text-sm text-slate-800">
                  <strong>{e.movimento ? (e.de_nome ? `${e.de_nome} → ${e.para_nome}` : e.para_nome) : TIPO[e.tipo] ?? e.tipo}</strong>
                  {e.movimento && e.tipo !== "avanco" && e.tipo !== "cadastro" && <span className="ml-2 text-xs text-slate-500">({TIPO[e.tipo] ?? e.tipo})</span>}
                  <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${e.comentario ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-500"}`}>{e.comentario ? "Comentário" : "Sistema"}</span>
                </p>
                {e.marcados && <p className="mt-0.5 inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">Para: {e.marcados}</p>}
                {e.texto && <p className={`whitespace-pre-wrap text-sm ${e.comentario ? "text-slate-700" : "text-slate-500"}`}>{e.texto}</p>}
                <p className="text-xs text-slate-400">{dataHora(e.criado_em)}{e.usuario_nome ? ` · ${e.usuario_nome}` : ""}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
