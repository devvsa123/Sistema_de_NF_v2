import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import {
  agendaDoDeposito, configAgendamento, dataBR, mensagensDoAgendamento, obterAgendamento, podeAnalisarAgendamento, podeReceberAgendamento,
  vagasParaFornecedor, termosExigidos, TERMOS, type ArquivoAg, type TipoArquivo,
} from "@/lib/agendamento";
import { Voltar } from "@/components/ui";
import { SeloAgendamento } from "@/components/SeloAgendamento";
import { FormAcao } from "@/components/FormAcao";
import { EnviarPdfAgendamento } from "@/components/EnviarPdfAgendamento";
import { AnaliseAgendamento, ChegadaAgendamento } from "@/components/AgendamentoAcoes";
import { textoVolumes, volumesConfirmadosPorDia, volumesDoAgendamento } from "@/lib/volumes-agenda";
import { ChatAgendamento } from "@/components/ChatAgendamento";
import { sugestoesDoAgendamento } from "@/lib/respostas";
import { SemLaudo } from "@/components/SemLaudo";
import { ResultadoEtiquetas } from "@/components/ResultadoEtiquetas";
import { ReverificarEtiquetas } from "@/components/ReverificarEtiquetas";
import { acaoCancelarAgendamento, acaoEnviarAgendamento, acaoExcluirAgendamento } from "@/app/acoes/agendamento";
import { cnpj, dataHora, moeda, numero } from "@/lib/format";

export const metadata = { title: "Agendamento de entrega" };

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaFmt = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return `${SEMANA[d.getUTCDay()]}, ${iso.split("-").reverse().join("/")}`; };
const tamanho = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function Marca({ v, rotulo }: { v: boolean | null; rotulo: string }) {
  return <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${v === true ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : v === false ? "bg-red-50 text-red-700 ring-red-200" : "bg-slate-50 text-slate-500 ring-slate-200"}`}>{v === true ? "✔" : v === false ? "✖" : "•"} {rotulo}</span>;
}

/** Cabeçalho de cada passo: número (ou ✔ quando pronto) e título. */
function Passo({ n, feito, titulo, children }: { n: number; feito: boolean; titulo: string; children: React.ReactNode }) {
  return (
    <section className="cartao p-5">
      <h2 className="flex items-center gap-2.5 text-[15px] font-semibold text-slate-900">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${feito ? "bg-emerald-500 text-white" : "bg-marinha text-white"}`}>{feito ? "✔" : n}</span>
        {titulo}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Arquivo({ f }: { f: ArquivoAg }) {
  return f.excluido_em
    ? f.tipo === "etiquetas"
      ? <span className="text-sm font-medium text-slate-700" title="Conferidas na confirmação do agendamento; o PDF não fica guardado">{f.nome} <span className="text-xs font-normal text-slate-500">(conferidas; o PDF não fica guardado)</span></span>
      : <span className="text-sm font-medium text-slate-700" title="Depois da chegada, o arquivo fica nos documentos da NF">{f.nome} <span className="text-xs font-normal text-slate-500">(está nos documentos da NF)</span></span>
    : <a href={`/api/agendamentos/arquivos/${f.id}`} target="_blank" rel="noopener" className="text-sm font-medium text-marinha hover:underline">📄 {f.nome} <span className="text-xs font-normal text-slate-500">({tamanho(f.tamanho)})</span></a>;
}

export default async function Agendamento({ params, searchParams }: PageProps<"/agendamentos/[id]">) {
  const u = await exigirUsuario();
  const a = await obterAgendamento(u, Number((await params).id));
  if (!a) notFound();
  const enviado = (await searchParams).enviado;
  const fornecedor = u.papel === "empresa";
  const [analista, recebedor, cfg, mensagens] = await Promise.all([podeAnalisarAgendamento(u), podeReceberAgendamento(u), configAgendamento(), mensagensDoAgendamento(u, a.id)]);
  const sugestoes = analista ? await sugestoesDoAgendamento(a) : [];
  const aberto = ["rascunho", "solicitado", "ajustes", "confirmado"].includes(a.status);
  const editavel = fornecedor && aberto;
  const arquivo = (t: TipoArquivo) => a.arquivos.find((f) => f.tipo === t);
  const arquivosDe = (t: TipoArquivo) => a.arquivos.filter((f) => f.tipo === t).sort((x, y) => x.id - y.id);
  const itens = a.itens ?? [];
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

  // janelas: o fornecedor escolhe entre as vagas; o Depósito vê todas as janelas (pode encaixar acima da capacidade)
  const vagas = editavel ? await vagasParaFornecedor(a.empresa_cnpj, a.id) : [];
  const atual = a.data && a.janela_id ? `${a.data}|${a.janela_id}` : "";
  // vaga reservada pelo Depósito para este fornecedor: vem marcada (a primeira) e os dias reservados aparecem primeiro
  const reservadaPadrao = vagas.flatMap((d) => d.janelas.filter((j) => j.reservada).map((j) => `${d.data}|${j.id}`))[0] ?? "";
  vagas.sort((x, y) => Number(y.janelas.some((j) => j.reservada)) - Number(x.janelas.some((j) => j.reservada)) || x.data.localeCompare(y.data));
  let opcoesAnalise: { valor: string; rotulo: string }[] = [];
  if (analista && ["solicitado", "ajustes", "confirmado"].includes(a.status)) {
    const dias = await agendaDoDeposito(a.id, a.empresa_cnpj);
    // a vaga é por fornecedor: quem já tem entrega na janela junta mais NF nela sem ocupar outra vaga
    opcoesAnalise = dias.filter((d) => !d.bloqueio).flatMap((d) => d.janelas.map((j) => ({
      valor: `${d.data}|${j.id}`,
      rotulo: `${diaFmt(d.data)} · ${j.inicio}–${j.fim} · ${j.ocupadas}/${j.capacidade} fornecedor(es)${j.bloqueio ? " · horário bloqueado (encaixe)" : j.reservada ? " · vaga reservada para este fornecedor" : j.minha ? " · já tem entrega deste fornecedor" : j.livres > 0 ? "" : " · lotado (encaixe)"}${d.exclusivoDe ? ` · dia exclusivo de ${d.exclusivoDe}` : ""}`,
    })));
    if (atual && !opcoesAnalise.some((o) => o.valor === atual)) opcoesAnalise.unshift({ valor: atual, rotulo: `${diaFmt(a.data ?? "")} · ${a.inicio}–${a.fim} (pedido)` });
  }
  // carga de cada dia: volumes das NF já confirmadas (sem esta), para decidir se dá para autorizar mais uma
  const cargas: Record<string, { dia: string; janela: string; comEsta: string }> = {};
  let volumesEsta = "";
  if (opcoesAnalise.length) {
    const datas = opcoesAnalise.map((o) => o.valor.split("|")[0]).sort();
    const [porDia, esta] = await Promise.all([volumesConfirmadosPorDia(datas[0], datas[datas.length - 1], a.id), volumesDoAgendamento(a.id)]);
    volumesEsta = esta ? `${esta.n.toLocaleString("pt-BR")}${esta.parcial ? "+" : ""} vol. (${esta.fonte})` : "volumes não informados";
    for (const o of opcoesAnalise) {
      const [data, jid] = o.valor.split("|");
      const d = porDia.get(data);
      const j = d?.porJanela[Number(jid)];
      const total = (d?.volumes ?? 0) + (esta?.n ?? 0);
      cargas[o.valor] = {
        dia: textoVolumes(d), janela: textoVolumes(j),
        comEsta: `${total.toLocaleString("pt-BR")}${(d?.semInfo || !esta || esta.parcial) ? "+" : ""} vol. em ${(d?.nfs ?? 0) + 1} NF`,
      };
      if (d) o.rotulo += ` · 📦 ${textoVolumes(d, true)} no dia`;
    }
  }
  // etiquetas: no rascunho e nos ajustes só contam as aprovadas pelo verificador automático (as antigas precisam ser reenviadas)
  const etiquetasOk = !!arquivo("etiquetas") && (!["rascunho", "ajustes"].includes(a.status) || !!arquivosDe("etiquetas").find((x) => x.verificacao)?.verificacao?.ok);
  const docsOk = (a.sem_laudo || !!arquivo("laudo")) && etiquetasOk;
  const exigidos = termosExigidos(a.sem_laudo);
  const total = mensagens?.length ?? 0;

  // situação explicada em uma frase, para o fornecedor saber o que fazer
  const SITUACAO: Record<string, string> = {
    rascunho: "Complete os passos abaixo e envie o agendamento ao Depósito.",
    solicitado: "O Depósito está conferindo a NF, o laudo e as etiquetas. Você será avisado aqui (e no sino) quando a data for confirmada.",
    ajustes: "O Depósito pediu ajustes. Corrija o que foi pedido e reenvie.",
    confirmado: `Entrega confirmada. Apresente o código ${a.codigo} e a NF ${a.numero_nf} na chegada ao Depósito, no dia e horário marcados.`,
    recebido: "Material recebido. A NF está em trâmite no Depósito.",
    recusado: "O agendamento foi recusado.",
    cancelado: "O agendamento foi cancelado.",
    nao_compareceu: "A entrega não compareceu na data marcada.",
  };

  const chat = (
    <ChatAgendamento id={a.id} inicial={mensagens ?? []} sugestoes={sugestoes} souFornecedor={fornecedor} podeEscrever={fornecedor || analista} alto
      ciencia={!fornecedor && a.ciente_em ? { em: new Date(a.ciente_em).toISOString(), por: a.ciente_por ?? "" } : null}
      titulo={fornecedor ? "Fale com o Depósito" : `Conversa com ${a.empresa_nome}`}
      subtitulo={fornecedor ? "Dúvidas, mudanças e avisos sobre esta entrega. Tudo fica registrado." : "O fornecedor vê as respostas aqui e no sino. Tudo fica no histórico da NF."} />
  );

  return (
    <div className="space-y-4">
      <Voltar href="/agendamentos">Agendamentos</Voltar>

      {enviado && a.status === "solicitado" && (
        <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
          ✔ Agendamento enviado ao Depósito! A NF já aparece em “Minhas notas” como <strong>Aguardando entrega</strong>. A confirmação da data chega por aqui e no sino.
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-4">
          {/* resumo da entrega */}
          <div className="cartao p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-2xl font-bold text-slate-800">NF {a.numero_nf}</h1>
                  <SeloAgendamento status={a.status} />
                </div>
                <p className="mt-1 text-slate-600">{a.empresa_nome} <span className="text-slate-400">· {cnpj(a.empresa_cnpj)}</span></p>
                <p className="mt-0.5 text-xs text-slate-500">Código da entrega: <strong className="font-mono text-slate-700">{a.codigo}</strong></p>
              </div>
              <div className="rounded-xl bg-slate-50 px-4 py-2 text-right ring-1 ring-slate-200">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Entrega</p>
                <p className="text-lg font-bold text-marinha">{a.data ? diaFmt(a.data) : "a escolher"}</p>
                {a.data && <p className="text-sm text-slate-600">{a.inicio}–{a.fim}</p>}
              </div>
            </div>
            <p className={`mt-3 rounded-lg px-3 py-2 text-sm ring-1 ${a.status === "confirmado" || a.status === "recebido" ? "bg-emerald-50 text-emerald-900 ring-emerald-200" : a.status === "ajustes" ? "bg-orange-50 text-orange-900 ring-orange-200" : ["recusado", "cancelado", "nao_compareceu"].includes(a.status) ? "bg-red-50 text-red-800 ring-red-200" : "bg-sky-50 text-sky-900 ring-sky-200"}`}>
              {SITUACAO[a.status]}
              {a.motivo && ["ajustes", "recusado", "cancelado"].includes(a.status) && <><br /><strong>{a.status === "ajustes" ? "O que corrigir:" : "Motivo:"}</strong> {a.motivo}</>}
              {a.status === "recebido" && a.nota_id && <> <Link href={`/notas/${a.nota_id}`} className="font-semibold underline">Acompanhar a NF</Link></>}
            </p>
            {a.analisado_em && !fornecedor && (
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                Conferência de {a.analisado_por} em {dataHora(a.analisado_em)}: <Marca v={a.nf_ok} rotulo="NF" /> <Marca v={a.laudo_ok} rotulo="Laudo" /> <Marca v={a.etiquetas_ok} rotulo="Etiquetas" />
              </p>
            )}
          </div>

          {a.termos && !editavel && (
            <div className="cartao p-5">
              <h2 className="text-[15px] font-semibold text-slate-900">Declarações do fornecedor</h2>
              <p className="mt-0.5 text-xs text-slate-500">Marcadas no envio do agendamento, em {dataHora(a.termos.em)}.{a.sem_laudo ? " Entrega sem laudo laboratorial." : ""}</p>
              <ul className="mt-2 space-y-1 text-sm text-slate-700">{a.termos.textos.map((t) => <li key={t}>✔ {t}</li>)}</ul>
            </div>
          )}

          {/* 1. a NF */}
          <Passo n={1} feito titulo="Nota fiscal">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-slate-500">Valor</dt><dd className="font-semibold">{a.valor ? moeda(a.valor) : "—"}</dd></div>
              <div><dt className="text-xs text-slate-500">Emissão</dt><dd>{dataBR(a.data_emissao)}</dd></div>
              <div><dt className="text-xs text-slate-500">Ordem de Compra (OC)</dt><dd>{a.oc ? <>{a.oc} <span className="text-xs text-slate-400">(lida da NF)</span></> : <span className="text-amber-700">não encontrada na NF</span>}</dd></div>
              <div><dt className="text-xs text-slate-500">Itens</dt><dd>{itens.length}</dd></div>
            </dl>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {arquivo("nf") && <Arquivo f={arquivo("nf")!} />}
              {arquivo("xml") && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">✔ XML autorizado pela SEFAZ</span>}
            </div>
            {itens.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-marinha">Ver os itens da NF</summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="tabela">
                    <thead><tr><th>#</th><th>Descrição</th><th className="text-right">Qtd.</th><th>Un.</th><th className="text-right">Valor</th></tr></thead>
                    <tbody>{itens.map((i) => (
                      <tr key={i.n}><td>{i.n}</td><td className="min-w-64">{i.descricao}</td><td className="text-right tabular-nums">{numero(i.qtd, Number.isInteger(i.qtd) ? 0 : 2)}</td><td>{i.un}</td><td className="text-right tabular-nums">{moeda(i.vTotal)}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </details>
            )}
          </Passo>

          {/* 2. laudo e etiquetas */}
          <Passo n={2} feito={docsOk} titulo={a.sem_laudo ? "Etiquetas GS1 (entrega sem laudo laboratorial)" : "Laudo laboratorial e etiquetas GS1"}>
            <p className="text-xs text-slate-500">
              {a.sem_laudo ? "" : `Laudo emitido nos últimos ${cfg.laudoMeses} meses (se o Termo de Referência não exige laudo, marque a opção abaixo do laudo). `}Etiquetas conforme os itens 4 e 5 do Manual de Embalagem e Acondicionamento (MAR 71000/522N), com as etiquetas dos itens e das caixas: ao enviar, a ferramenta lê os códigos GS1 DataMatrix e GS1-128, confere cada etiqueta com os itens da NF (pelo NSN/PI e pelo GTIN) e só aceita etiquetas de acordo com o manual. O laudo e as etiquetas podem ir em mais de um PDF.
            </p>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {(["laudo", "etiquetas"] as const).map((t) => {
                const f = arquivo(t);
                const lista = arquivosDe(t);
                const verif = lista.find((x) => x.verificacao)?.verificacao;
                const dispensado = t === "laudo" && a.sem_laudo;
                return (
                  <div key={t} className={`rounded-lg border p-3 ${t === "etiquetas" ? "md:col-span-2" : ""} ${f || dispensado ? "border-emerald-200 bg-emerald-50/30" : "border-dashed border-slate-300"}`}>
                    <p className="text-sm font-semibold text-slate-800">{t === "laudo" ? "Laudo laboratorial (PDF)" : "Etiquetas GS1 (PDF)"} {(f || dispensado) && <span className="text-emerald-600">✔</span>}</p>
                    <div className="mt-1">{dispensado ? <p className="text-sm text-slate-700">Não exigido para esta entrega <span className="text-xs text-slate-500">(declarado pelo fornecedor)</span></p>
                      : lista.length ? <ul className="space-y-0.5">{lista.map((x, i) => <li key={x.id}>{lista.length > 1 && <span className="mr-1 text-xs text-slate-500">{i + 1})</span>}<Arquivo f={x} /></li>)}</ul>
                      : <p className="text-sm text-slate-500">Ainda não enviado.</p>}</div>
                    {t === "etiquetas" && f && (
                      <div className="mt-2 space-y-1">
                        {verif ? <ResultadoEtiquetas r={verif} compacto={fornecedor} />
                          : <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Enviadas antes do verificador automático{editavel ? ": envie o PDF de novo para a verificação." : "."}</p>}
                        {analista && !f.excluido_em && <ReverificarEtiquetas agendamentoId={a.id} arquivoIds={lista.filter((x) => !x.excluido_em).map((x) => x.id)} rotulo={verif ? "Verificar de novo" : "Verificar as etiquetas agora"} />}
                      </div>
                    )}
                    {editavel && t === "laudo" && <SemLaudo id={a.id} inicial={a.sem_laudo} />}
                    {editavel && !dispensado && (
                      <div className="mt-2 border-t border-slate-100 pt-2">
                        <EnviarPdfAgendamento id={a.id} tipo={t} rotulo={f ? "Trocar o(s) arquivo(s)" : "Escolher o(s) PDF(s)"} botao={f ? "Trocar" : "Enviar"} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {!editavel && a.laudo_emissao && <p className="mt-2 text-sm text-slate-600">Laudo emitido em <strong>{dataBR(a.laudo_emissao)}</strong>{a.volumes ? <> · <strong>{a.volumes}</strong> volume(s)</> : null}</p>}
          </Passo>

          {/* 3. data e horário (fornecedor) */}
          {editavel && (
            <Passo n={3} feito={a.status !== "rascunho" && !!a.data} titulo="Data, horário e declarações">
              {!docsOk && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Envie o laudo e as etiquetas (passo 2) antes de enviar o agendamento.</p>}
              <FormAcao acao={acaoEnviarAgendamento} botao={a.status === "rascunho" ? "Enviar agendamento ao Depósito" : a.status === "confirmado" ? "Salvar alterações" : "Reenviar ao Depósito"}
                className="space-y-4" classeBotao="botao h-11 w-full text-base sm:w-auto sm:px-8">
                <input type="hidden" name="id" value={a.id} />
                <div className="grid gap-3 sm:grid-cols-3">
                  {!a.oc && (
                    <label className="block"><span className="rotulo">Ordem de Compra (OC) *</span><input name="oc" required maxLength={60} className="campo" placeholder="A NF não traz a OC" /></label>
                  )}
                  {!a.sem_laudo && (
                    <label className="block"><span className="rotulo">Data de emissão do laudo *</span><input name="laudo_emissao" type="date" defaultValue={a.laudo_emissao ?? ""} required max={hoje} className="campo" title="A data impressa no laudo laboratorial (não é a data da entrega)" /><span className="mt-0.5 block text-[11px] text-slate-500">A data impressa no laudo laboratorial, <b>não a data da entrega</b> (a entrega é escolhida abaixo).</span></label>
                  )}
                  <label className="block"><span className="rotulo">Quantidade de volumes (caixas)</span><input name="volumes" type="number" min={1} defaultValue={a.volumes ?? ""} className="campo" placeholder="opcional" /></label>
                </div>
                <fieldset>
                  <legend className="rotulo">Escolha o dia e o horário * <span className="font-normal normal-case text-slate-500">(dias com vaga, com pelo menos {cfg.antecedencia} dia(s) útil(eis) de antecedência para o Depósito conferir os documentos; você pode marcar várias NF no mesmo dia e horário)</span></legend>
                  {a.status === "confirmado" && <p className="mb-2 text-xs text-amber-700">Mudar o horário de uma entrega confirmada volta para a conferência do Depósito.</p>}
                  {vagas.length === 0 ? <p className="text-sm text-red-700">Não há horários livres nos próximos {cfg.horizonte} dias. Fale com o Depósito pela conversa.</p> : (
                    <div className="mt-1 grid max-h-96 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 2xl:grid-cols-3">
                      {vagas.map((d) => (
                        <div key={d.data} className={`rounded-lg border p-2 ${d.janelas.some((j) => j.reservada) ? "border-dashed border-violet-400 bg-violet-50" : "border-slate-200"}`}>
                          <p className="text-xs font-semibold text-slate-700">{diaFmt(d.data)}</p>
                          <div className="mt-1 space-y-1">
                            {d.janelas.filter((j) => j.livres > 0).map((j) => (
                              <label key={j.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50 has-[:checked]:bg-marinha has-[:checked]:text-white">
                                <input type="radio" name="janela" value={`${d.data}|${j.id}`} required defaultChecked={atual ? atual === `${d.data}|${j.id}` : j.reservada && `${d.data}|${j.id}` === reservadaPadrao} />
                                <span className="whitespace-nowrap">{j.inicio < "12:00" ? "Manhã" : "Tarde"} · {j.inicio}–{j.fim}</span>
                                {j.reservada && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-semibold text-violet-900">Reservado para você</span>}
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </fieldset>
                <fieldset className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <legend className="rotulo px-1">Declarações * <span className="font-normal normal-case text-slate-500">(marque todas para enviar)</span></legend>
                  <div className="space-y-2">
                    {exigidos.map((k) => (
                      <label key={k} className={`flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-white ${k === "laudo" ? "bg-amber-50 ring-1 ring-amber-200" : ""}`}>
                        <input type="checkbox" name="termo" value={k} required className="mt-0.5" defaultChecked={!!a.termos?.chaves.includes(k)} />
                        <span className="text-slate-800">{TERMOS[k]}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </FormAcao>
            </Passo>
          )}

          {/* Depósito: conferência prévia */}
          {analista && ["solicitado", "ajustes", "confirmado"].includes(a.status) && (
            <div className="cartao border-l-4 border-l-amber-500 p-5">
              <h2 className="text-[15px] font-semibold text-slate-900">Conferência prévia do Depósito</h2>
              <p className="mb-3 mt-0.5 text-xs text-slate-500">Abra a NF, o laudo e as etiquetas, marque o que está conforme e confirme a data, ou peça ajustes (o fornecedor corrige e reenvia). Dúvidas: use a conversa.</p>
              <AnaliseAgendamento id={a.id} semLaudo={a.sem_laudo} inicial={{ nf_ok: a.nf_ok, laudo_ok: a.laudo_ok, etiquetas_ok: a.etiquetas_ok }} janelas={opcoesAnalise} atual={atual || opcoesAnalise[0]?.valor || ""} cargas={cargas} volumesEsta={volumesEsta} />
            </div>
          )}

          {/* Pré-Recebimento: chegada */}
          {recebedor && a.status === "confirmado" && (
            <div className="cartao border-l-4 border-l-emerald-500 p-5">
              <h2 className="text-[15px] font-semibold text-slate-900">Chegada da entrega</h2>
              <p className="mb-3 mt-0.5 text-xs text-slate-500">Quando o fornecedor chegar: confirme a chegada. A NF sai de “Aguardando entrega” e vai para o Pré Recebimento, com a NF e o(s) laudo(s) nos documentos (as etiquetas já foram conferidas e não ficam guardadas).</p>
              <ChegadaAgendamento id={a.id} numero={a.numero_nf} />
            </div>
          )}

          {aberto && (fornecedor || analista) && (
            <details className="cartao p-5">
              <summary className="cursor-pointer text-sm font-semibold text-red-700">Cancelar este agendamento</summary>
              <FormAcao acao={acaoCancelarAgendamento} botao="Cancelar agendamento" classeBotao="botao-perigo h-9 text-sm" className="mt-3 flex flex-wrap items-end gap-2" confirmar="Cancelar este agendamento? A vaga fica livre e a NF sai de “Aguardando entrega”.">
                <input type="hidden" name="id" value={a.id} />
                <label className="block min-w-64 flex-1"><span className="rotulo">Motivo</span><input name="motivo" className="campo" maxLength={500} /></label>
              </FormAcao>
            </details>
          )}

          <details className="cartao p-5">
            <summary className="cursor-pointer text-[15px] font-semibold text-slate-900">Histórico do agendamento</summary>
            <ol className="mt-3 space-y-2 border-l-2 border-slate-200 pl-4">
              {a.eventos.filter((e) => !e.mensagem).map((e) => (
                <li key={e.id} className="text-sm">
                  <p className="text-slate-800">{e.texto}</p>
                  <p className="text-xs text-slate-400">{dataHora(e.criado_em)} · {fornecedor ? (e.fornecedor ? e.usuario_nome : "Depósito") : `${e.usuario_nome}${e.fornecedor ? " (fornecedor)" : ""}`}</p>
                </li>
              ))}
            </ol>
          </details>

          {u.papel === "admin" && (
            <details className="cartao border-l-4 border-l-red-500 p-5">
              <summary className="cursor-pointer text-sm font-semibold text-red-700">Excluir o histórico deste agendamento (administrador geral)</summary>
              <p className="mt-2 text-xs text-slate-600">Apaga o agendamento com todos os eventos, a conversa com o fornecedor e os arquivos. {a.nota_id
                ? "A NF continua no sistema, sem o histórico do agendamento (fica só o registro de que ele foi excluído); se ela ainda estava “Aguardando entrega”, sai junto."
                : "Não há NF ligada a ele."} Não dá para desfazer.</p>
              <FormAcao acao={acaoExcluirAgendamento} botao="Excluir agendamento e conversa" classeBotao="botao-perigo h-9 text-sm" className="mt-3"
                confirmar={`Excluir o agendamento ${a.codigo} (NF ${a.numero_nf}) com todo o histórico, a conversa e os arquivos? Não dá para desfazer.`}>
                <input type="hidden" name="id" value={a.id} />
              </FormAcao>
            </details>
          )}
        </div>

        {/* conversa: fixa ao lado no computador */}
        <div className="lg:sticky lg:top-20">{chat}</div>
      </div>

      {/* no celular: atalho flutuante para a conversa */}
      <a href="#conversa" className="fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full bg-marinha px-4 py-3 text-sm font-bold text-white shadow-xl ring-4 ring-marinha/20 lg:hidden print:hidden">
        💬 {fornecedor ? "Falar com o Depósito" : "Conversa"}{total > 0 && <span className="rounded-full bg-white/20 px-1.5 text-xs">{total}</span>}
      </a>
    </div>
  );
}
