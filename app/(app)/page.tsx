import Link from "next/link";
import { assinaturasSobMedida, etapaDoCampo, pendenciasAteAgora, podeEscolherModalidade, type PendenciaFila } from "@/lib/documentos";
import { SobMedidaAssinaturas } from "@/components/SobMedidaAssinaturas";
import { PrioridadesFila } from "@/components/Prioridades";
import { ChegadasAgendadas } from "@/components/ChegadasAgendadas";
import { chegadasDoDia, podeReceberAgendamento } from "@/lib/agendamento";
import { prioridadesAbertas } from "@/lib/prioridades";
import { etapaPreRecebimento } from "@/lib/recebimento";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { etapasAtivas, etapasDoUsuario, podeArmazenar, podeEditarIdPa, podeTratarReprovadas, prazoReprovada, vizinhos } from "@/lib/fluxo";
import { categoriaValida, contagemFilas, fila } from "@/lib/notas";
import { dias, farol, moeda, data } from "@/lib/format";
import { podeEmitirLaudo } from "@/lib/laudo";
import { FilaTabela, type BotaoFila, type LinhaFila } from "@/components/FilaTabela";
import { caixasDasNotas, type CaixasNF } from "@/lib/caixas";
import { Indicador, Vazio, Cabecalho } from "@/components/ui";

export default async function MinhaFila({ searchParams }: PageProps<"/">) {
  const u = await exigirUsuario();
  if (u.papel !== "admin" && u.papel !== "interno") redirect("/notas");

  const sp = await searchParams;
  // NF ou Mapas de devolução: o mesmo caminho, em trâmites separados (botão discreto no topo da fila)
  const categoria = categoriaValida(sp.cat);
  const mapa = categoria === "mapa";
  const [etapas, contagem, contagemOutra, prazoReprov] = await Promise.all([etapasAtivas(), contagemFilas(categoria), contagemFilas(mapa ? "nf" : "mapa"), prazoReprovada()]);
  const q = (aba: string) => `/?${mapa ? "cat=mapa&" : ""}aba=${aba}`;
  const perito = podeEmitirLaudo(u, etapas);
  const abas = [
    ...etapasDoUsuario(u, etapas).map((e) => ({ chave: `e${e.id}`, nome: e.nome })),
    ...(podeTratarReprovadas(u) ? [{ chave: "reprovadas", nome: "Reprovadas" }] : []),
    ...(podeArmazenar(u, etapas) ? [{ chave: "armazenar", nome: "Para armazenar" }] : []),
  ];
  if (!abas.length)
    return <Vazio>Seu usuário ainda não está associado a nenhuma etapa do caminho. Procure o administrador do sistema.</Vazio>;

  const pedida = String(sp.aba ?? "");
  const aba = abas.find((a) => a.chave === pedida) ?? abas[0];
  const etapa = aba.chave.startsWith("e") ? etapas.find((e) => `e${e.id}` === aba.chave)! : null;
  const notas = await fila(etapa ? { etapa: etapa.id } : (aba.chave as "reprovadas" | "armazenar"), categoria);
  const totalOutra = abas.reduce((s, a) => s + (contagemOutra[a.chave] ?? 0), 0);
  // NF sob medida: o certificado passa de setor em setor; quem está na vez vê a NF no topo, e o Controle acompanha todas
  const sobMedida = !mapa ? await assinaturasSobMedida() : [];
  // quantas NF sob medida aguardam a assinatura de cada etapa (aparece nas abas)
  const vezPorEtapa = new Map<string, number>();
  const controle = etapas.find((e) => /controle/i.test(`${e.nome} ${e.setor}`));
  for (const s of sobMedida) {
    // sem modalidade escolhida, a NF aguarda o Controle
    const e = s.vez ? etapas[etapaDoCampo(s.vez, etapas)] : !s.modalidade ? controle : null;
    if (e) vezPorEtapa.set(`e${e.id}`, (vezPorEtapa.get(`e${e.id}`) ?? 0) + 1);
  }
  const daVez = (s: (typeof sobMedida)[number]) => !!s.vez && etapas[etapaDoCampo(s.vez, etapas)]?.id === etapa?.id;
  // prioridades do administrador: o pedido aparece no topo da fila do setor que resolve
  const prioridades = !mapa ? await prioridadesAbertas() : [];
  const prioPorEtapa = new Map<string, number>();
  // assinatura que espera outra do mesmo documento (ordem do trâmite) só aparece quando chegar a vez do setor
  for (const p of prioridades) if (!p.aguardando) prioPorEtapa.set(`e${p.etapa_id}`, (prioPorEtapa.get(`e${p.etapa_id}`) ?? 0) + 1);
  const prioPorNota = new Map<number, string[]>();
  for (const p of prioridades) prioPorNota.set(p.nota_id, [...(prioPorNota.get(p.nota_id) ?? []), `${p.rotulo} — ${p.etapa}`]);
  // Pré-Recebimento: entregas agendadas e confirmadas para hoje (a NF entra no trâmite na chegada)
  const pre = etapaPreRecebimento(etapas);
  const hojeSP = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const recebeAgendadas = !mapa && !!etapa && !!pre && etapa.id === pre.id && (await podeReceberAgendamento(u));
  const chegadas = recebeAgendadas
    ? (await chegadasDoDia()).map((c) => {
        const dia = c.data ?? hojeSP;
        return { id: c.id, codigo: c.codigo, empresa: c.empresa_nome, numero: c.numero_nf, oc: c.oc ?? "", volumes: c.volumes,
          quando: `${dia === hojeSP ? "hoje" : dia.split("-").reverse().join("/")}, ${c.inicio}–${c.fim}`, atrasada: dia < hojeSP };
      })
    : [];
  const ehControle = !!etapa && /controle/i.test(`${etapa.nome} ${etapa.setor}`);
  const prazo = etapa ? etapa.prazo_dias : aba.chave === "reprovadas" ? prazoReprov : null;

  const botoes: BotaoFila[] = [];
  if (etapa) {
    const { anterior, proxima } = vizinhos(etapas, etapa.id);
    if (anterior) botoes.push({ acao: "retornar", rotulo: `← Devolver para ${anterior.nome}`, estilo: "sec" });
    if (etapa.permite_reprovar) botoes.push({ acao: "reprovar", rotulo: "Reprovar", estilo: "perigo" });
    if (etapa.exige_arrecadacao) botoes.push({ acao: "arrecadar", rotulo: "Marcar como arrecadada", estilo: "sec" });
    botoes.push({ acao: "avancar", rotulo: proxima ? `Enviar para ${proxima.nome} →` : "Finalizar ✓" });
  } else if (aba.chave === "reprovadas") {
    // a NF reprovada volta para a etapa em que foi reprovada (normalmente a Perícia)
    const origens = [...new Set(notas.map((n) => n.etapa_nome).filter(Boolean))];
    const destino = origens.length === 1 ? origens[0] : "a etapa em que foi reprovada";
    botoes.push({ acao: "reabrir", rotulo: `← Voltar para ${destino}`, estilo: "sec" }, { acao: "retirar", rotulo: "Retirada pelo fornecedor" });
  } else botoes.push({ acao: "armazenar", rotulo: "Marcar como armazenada" });

  // o que falta até a etapa atual (documentos e assinaturas), acumulado das etapas anteriores
  const pend = mapa ? new Map<number, PendenciaFila>() : await pendenciasAteAgora(notas);
  // total de caixas de cada NF (padrão do estoque ou volumes da NF), para montar as filas de contagem
  const caixas = mapa ? new Map<number, CaixasNF>() : await caixasDasNotas(notas.map((n) => n.id));
  const linhas: LinhaFila[] = notas.map((n) => ({
    caixas: caixas.get(n.id) ?? null,
    id: n.id, numero: n.numero, empresa: n.emit_nome, valor: moeda(n.valor), oc: n.oc ?? "", recebida: data(n.recebida_em), total: dias(n.dias_total),
    dias: aba.chave === "armazenar" ? dias(n.dias_arrecadada) : dias(n.dias_etapa),
    farol: prazo !== null ? farol(Number(n.dias_etapa), prazo) : null,
    obs: n.ultima_obs ?? "", comentarios: n.n_comentarios ?? 0, docs: n.n_docs ?? 0, docsFaltando: [...(pend.get(n.id)?.documentos ?? []), ...(pend.get(n.id)?.assinaturas ?? []).map((a) => `assinatura ${a}`)].join(", "),
    faltaDocs: pend.get(n.id)?.documentos ?? [], faltaAssinaturas: pend.get(n.id)?.assinaturas ?? [], sobMedida: !!n.sob_medida, servico: n.tipo_nf === "servico", parcial: !!n.parcial, parcialMotivo: n.parcial_motivo ?? "", pendenciasAdmin: prioPorNota.get(n.id), complemento: !!n.complemento_de, reprovacao: n.status === "em_tramite" ? (n.indicacao_reprovacao ?? "") : "",
    idPa: n.id_pa ?? "", editaIdPa: !mapa && podeEditarIdPa(u, etapas, n),
    exigeIdPa: !mapa && !!n.exige_id_pa && n.status === "em_tramite" && !!etapas.find((x) => x.id === n.etapa_id)?.edita_id_pa, obsOc: n.obs_oc ?? "", arrecadada: !!n.arrecadada_em,
    situacao: aba.chave === "reprovadas" ? `Reprovada em ${n.etapa_nome ?? "—"}` : undefined,
  }));
  const atrasadas = prazo !== null ? notas.filter((n) => Number(n.dias_etapa) > prazo).length : 0;
  const media = notas.length ? notas.reduce((s, n) => s + Number(n.dias_etapa), 0) / notas.length : 0;
  const valorTotal = notas.reduce((s, n) => s + Number(n.valor), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Cabecalho titulo={mapa ? "Minha fila · Mapas de devolução" : "Minha fila"} descricao={mapa
          ? "Mapas de devolução dos CAM aguardando ação nas etapas em que você atua, na ordem de chegada. Mesmo caminho das NF, sem a exigência de documentos."
          : "Notas fiscais aguardando ação nas etapas em que você atua, na ordem de chegada (a que chegou primeiro ao depósito fica no topo). Selecione as NF e use os botões no fim da lista para tramitar."} />
        <div className="inline-flex shrink-0 rounded-lg bg-slate-100 p-0.5 text-xs font-semibold" role="group" aria-label="Trâmite">
          <Link href="/" className={`rounded-md px-3 py-1.5 ${!mapa ? "bg-white text-marinha shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>NF</Link>
          <Link href="/?cat=mapa" className={`rounded-md px-3 py-1.5 ${mapa ? "bg-white text-teal-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
            Mapas de devolução{!mapa && totalOutra > 0 && <span className="ml-1 rounded-full bg-teal-600 px-1.5 text-[10px] text-white">{totalOutra}</span>}
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {abas.map((a) => (
          <Link
            key={a.chave}
            href={q(a.chave)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-inset transition ${
              a.chave === aba.chave ? "bg-marinha text-white ring-marinha" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
            }`}
          >
            {a.nome}
            <span className={`ml-2 rounded-full px-1.5 text-xs ${a.chave === aba.chave ? "bg-white/20" : "bg-slate-100 text-slate-600"}`}>
              {contagem[a.chave] ?? 0}
            </span>
            {!!prioPorEtapa.get(a.chave) && <span title="Prioridades do administrador para este setor" className="ml-1 rounded-full bg-amber-500 px-1.5 text-xs text-white">⚡ {prioPorEtapa.get(a.chave)}</span>}
            {!!vezPorEtapa.get(a.chave) && <span title="NF sob medida aguardando este setor (assinatura do certificado ou, no Controle, a escolha da modalidade)" className="ml-1 rounded-full bg-violet-600 px-1.5 text-xs text-white">✍ {vezPorEtapa.get(a.chave)}</span>}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador titulo={mapa ? "Mapas na fila" : "Notas na fila"} valor={notas.length} />
        {!mapa && <Indicador titulo="Valor total" valor={moeda(valorTotal)} />}
        {prazo !== null && (
          <>
            <Indicador titulo={`Acima do prazo (${prazo} dias)`} valor={atrasadas} cor={atrasadas ? "text-red-600" : "text-emerald-600"} />
            <Indicador
              titulo="Tempo médio na etapa" valor={notas.length ? dias(media) : "—"}
              cor={media > prazo ? "text-red-600" : media > prazo * 0.7 ? "text-amber-600" : "text-emerald-600"}
            />
          </>
        )}
      </div>

      {recebeAgendadas && <ChegadasAgendadas itens={chegadas} />}

      {etapa && <PrioridadesFila itens={prioridades.filter((p) => p.etapa_id === etapa.id && !p.aguardando)} />}

      {etapa && (ehControle
        ? <SobMedidaAssinaturas itens={sobMedida} modo="acompanhar" minhaVez={daVez} escolhe={podeEscolherModalidade(u, etapas)} />
        : <SobMedidaAssinaturas itens={sobMedida.filter(daVez)} modo="assinar" minhaVez={daVez} />)}

      {notas.length === 0 ? (
        <Vazio>{mapa ? "Nenhum mapa de devolução nesta fila." : "Nenhuma nota fiscal nesta fila."} 🎉</Vazio>
      ) : (
        <FilaTabela key={`${categoria}-${aba.chave}`} linhas={linhas} botoes={botoes} mostrarArrecadacao={!!etapa?.exige_arrecadacao}
          laudo={!mapa && perito && (!!etapa?.emite_laudo || aba.chave === "reprovadas")} docsRecebimento={!mapa && (u.papel === "interno" || u.papel === "admin") && !!etapa?.emite_docs_recebimento}
          finalizarAdmin={u.papel === "admin" && !!etapa}
          reclassificar={u.papel === "admin" ? (mapa ? "nf" : "mapa") : undefined} mapas={mapa}
          minutaTav={!mapa && !!etapa && etapa.id === etapaPreRecebimento(etapas)?.id && (u.papel === "admin" || (u.papel === "interno" && u.etapas.includes(etapa.id)))} volta={q(aba.chave)} />
      )}
    </div>
  );
}
