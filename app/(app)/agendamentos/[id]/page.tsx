import Link from "next/link";
import { notFound } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import {
  agendaDoDeposito, configAgendamento, dataBR, NOME_ARQUIVO, obterAgendamento, podeAnalisarAgendamento, podeReceberAgendamento, vagasParaFornecedor, type TipoArquivo,
} from "@/lib/agendamento";
import { Voltar } from "@/components/ui";
import { SeloAgendamento } from "@/components/SeloAgendamento";
import { FormAcao } from "@/components/FormAcao";
import { EnviarPdfAgendamento } from "@/components/EnviarPdfAgendamento";
import { AnaliseAgendamento, ChegadaAgendamento } from "@/components/AgendamentoAcoes";
import { MensagemAgendamento } from "@/components/MensagemAgendamento";
import { marcarAgendamentoLido } from "@/lib/notificacoes";
import { acaoCancelarAgendamento, acaoEnviarAgendamento } from "@/app/acoes/agendamento";
import { cnpj, dataHora, moeda, numero } from "@/lib/format";

export const metadata = { title: "Agendamento de entrega" };

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaFmt = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return `${SEMANA[d.getUTCDay()]}, ${iso.split("-").reverse().join("/")}`; };

function Item({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === "") return null;
  return <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{rotulo}</dt><dd className="mt-0.5 text-sm text-slate-800">{children}</dd></div>;
}

function Marca({ v, rotulo }: { v: boolean | null; rotulo: string }) {
  return <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${v === true ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : v === false ? "bg-red-50 text-red-700 ring-red-200" : "bg-slate-50 text-slate-500 ring-slate-200"}`}>{v === true ? "✔" : v === false ? "✖" : "•"} {rotulo}</span>;
}

export default async function Agendamento({ params, searchParams }: PageProps<"/agendamentos/[id]">) {
  const u = await exigirUsuario();
  const a = await obterAgendamento(u, Number((await params).id));
  if (!a) notFound();
  await marcarAgendamentoLido(u, a.id); // as novidades deste agendamento deixam de aparecer no sino
  const enviado = (await searchParams).enviado;
  const fornecedor = u.papel === "empresa";
  const [analista, recebedor, cfg] = await Promise.all([podeAnalisarAgendamento(u), podeReceberAgendamento(u), configAgendamento()]);
  const aberto = ["rascunho", "solicitado", "ajustes", "confirmado"].includes(a.status);
  const editavel = fornecedor && aberto;
  const arquivo = (t: TipoArquivo) => a.arquivos.find((f) => f.tipo === t);
  const itens = a.itens ?? [];
  const mensagens = a.eventos.filter((e) => e.mensagem).reverse(); // da mais antiga para a mais nova
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

  // janelas: o fornecedor escolhe entre as vagas; o Depósito vê todas as janelas (pode encaixar acima da capacidade)
  const vagas = editavel ? await vagasParaFornecedor(a.id) : [];
  const atual = a.data && a.janela_id ? `${(a.data ?? "")}|${a.janela_id}` : "";
  let opcoesAnalise: { valor: string; rotulo: string }[] = [];
  if (analista && ["solicitado", "ajustes", "confirmado"].includes(a.status)) {
    const dias = await agendaDoDeposito(a.id);
    opcoesAnalise = dias.filter((d) => !d.bloqueio).flatMap((d) => d.janelas.map((j) => ({
      valor: `${d.data}|${j.id}`, rotulo: `${diaFmt(d.data)} · ${j.inicio}–${j.fim} · ${j.livres > 0 ? `${j.livres} vaga(s)` : "lotado (encaixe)"}`,
    })));
    if (atual && !opcoesAnalise.some((o) => o.valor === atual)) opcoesAnalise.unshift({ valor: atual, rotulo: `${diaFmt((a.data ?? ""))} · ${a.inicio}–${a.fim} (pedido)` });
  }

  return (
    <div className="space-y-4">
      <Voltar href="/agendamentos">Agendamentos</Voltar>

      {enviado && a.status === "solicitado" && (
        <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
          ✔ Agendamento enviado. O Depósito vai conferir a NF, o laudo e as etiquetas e confirmar a data. Acompanhe a situação nesta página.
        </p>
      )}

      <div className="cartao p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-800">Entrega <span className="font-mono">{a.codigo}</span></h1>
              <SeloAgendamento status={a.status} />
            </div>
            <p className="mt-1 text-slate-600">{a.empresa_nome} <span className="text-slate-400">· {cnpj(a.empresa_cnpj)}</span></p>
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Entrega</p>
            <p className="text-lg font-bold text-marinha">{a.data ? `${diaFmt((a.data ?? ""))}` : "a escolher"}</p>
            {a.data && <p className="text-sm text-slate-600">{a.inicio}–{a.fim}</p>}
          </div>
        </div>
        {a.status === "confirmado" && (
          <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
            <strong>Entrega confirmada.</strong> Apresente o código <strong className="font-mono">{a.codigo}</strong> e a NF {a.numero_nf} na chegada ao Depósito, no dia e horário marcados.
          </p>
        )}
        {(a.status === "ajustes" || a.status === "recusado" || a.status === "cancelado") && a.motivo && (
          <p className={`mt-3 rounded-lg px-3 py-2 text-sm ring-1 ${a.status === "ajustes" ? "bg-orange-50 text-orange-900 ring-orange-200" : "bg-red-50 text-red-800 ring-red-200"}`}>
            <strong>{a.status === "ajustes" ? "Ajustes pedidos pelo Depósito:" : a.status === "recusado" ? "Motivo da recusa:" : "Motivo do cancelamento:"}</strong> {a.motivo}
            {a.status === "ajustes" && fornecedor && <span className="block text-xs">Corrija os arquivos ou os dados abaixo e clique em “Reenviar para conferência”.</span>}
          </p>
        )}
        {a.status === "recebido" && a.nota_id && (
          <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-sky-200">
            Recebida em {dataHora(a.recebido_em!)}{a.recebido_por ? ` por ${a.recebido_por}` : ""}. <Link href={`/notas/${a.nota_id}`} className="font-semibold underline">Acompanhar a NF {a.numero_nf}</Link>
          </p>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 md:grid-cols-4 lg:grid-cols-6">
          <Item rotulo="NF">{a.numero_nf}{a.serie ? ` / série ${a.serie}` : ""}</Item>
          <Item rotulo="Valor">{a.valor ? moeda(a.valor) : null}</Item>
          <Item rotulo="Emissão">{a.data_emissao ? dataBR(a.data_emissao) : null}</Item>
          <Item rotulo="OC">{a.oc}</Item>
          <Item rotulo="Processo">{a.processo}</Item>
          <Item rotulo="Primeira entrega da OC">{a.status !== "rascunho" ? (a.primeira_entrega ? "Sim" : "Não") : null}</Item>
          <Item rotulo="Laudo emitido em">{a.laudo_emissao ? dataBR(a.laudo_emissao) : null}</Item>
          <Item rotulo="Volumes">{a.volumes}</Item>
          <Item rotulo="Peso (kg)">{a.peso_kg ? numero(Number(a.peso_kg), 1) : null}</Item>
          <Item rotulo="Veículo">{a.veiculo}</Item>
          <Item rotulo="Contato">{[a.contato_nome, a.contato_email].filter(Boolean).join(" · ")}</Item>
        </dl>
        {a.chave && <p className="mt-3 break-all font-mono text-xs text-slate-400">Chave: {a.chave}</p>}
        {a.obs && <p className="mt-2 text-sm text-slate-600"><strong>Observações:</strong> {a.obs}</p>}
      </div>

      {/* arquivos */}
      <div className="cartao p-5">
        <h2 className="text-[15px] font-semibold text-slate-900">Documentos para a conferência prévia</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          O laudo laboratorial precisa ter sido emitido nos últimos {cfg.laudoMeses} meses. As etiquetas devem seguir os itens 4 e 5 do Manual de Embalagem e Acondicionamento (MAR 71000/522N):
          PI, QR Code, GTIN, descrição, quantidade e tamanho. Materiais com etiquetas fora do padrão ou laudo fora do prazo são recusados.
        </p>
        {a.analisado_em && (
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            Conferência de {a.analisado_por} em {dataHora(a.analisado_em)}: <Marca v={a.nf_ok} rotulo="NF" /> <Marca v={a.laudo_ok} rotulo="Laudo" /> <Marca v={a.etiquetas_ok} rotulo="Etiquetas" />
          </p>
        )}
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {(["nf", "laudo", "etiquetas"] as TipoArquivo[]).map((t) => {
            const f = arquivo(t);
            return (
              <div key={t} className={`rounded-lg border p-3 ${f ? "border-slate-200" : "border-dashed border-red-300 bg-red-50/40"}`}>
                <p className="text-sm font-semibold text-slate-800">{NOME_ARQUIVO[t]}</p>
                {f ? (
                  <p className="mt-1 text-sm">
                    {f.excluido_em ? <span className="font-medium text-slate-700" title="Depois da chegada, o arquivo fica nos documentos da NF">{f.nome} <span className="text-xs font-normal text-slate-500">(está nos documentos da NF)</span></span>
                      : <a href={`/api/agendamentos/arquivos/${f.id}`} target="_blank" rel="noopener" className="font-medium text-marinha hover:underline">{f.nome}</a>}
                    <span className="block text-xs text-slate-500">{f.tamanho >= 1048576 ? `${(f.tamanho / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(f.tamanho / 1024))} KB`} · {dataHora(f.criado_em)}</span>
                  </p>
                ) : <p className="mt-1 text-sm text-red-700">Falta enviar.</p>}
                {t === "nf" && arquivo("xml") && (
                  <p className="mt-1.5 text-xs">
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">✔ XML autorizado pela SEFAZ</span>{" "}
                    {arquivo("xml")!.excluido_em ? <span className="text-slate-500">(está na NF)</span>
                      : <a href={`/api/agendamentos/arquivos/${arquivo("xml")!.id}?baixar`} className="font-medium text-marinha hover:underline">baixar XML</a>}
                    <span className="block text-slate-500">A DANFE acima foi gerada a partir do XML.</span>
                  </p>
                )}
                {editavel && (t === "laudo" || t === "etiquetas") && (
                  <div className="mt-2 border-t border-slate-100 pt-2">
                    <EnviarPdfAgendamento id={a.id} tipo={t} rotulo={f ? "Trocar o arquivo" : "Enviar o PDF"} botao={f ? "Trocar" : "Enviar"}
                      ajuda={t === "etiquetas" ? "Um PDF com as etiquetas geradas (se forem imagens, junte num único PDF)." : undefined} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {itens.length > 0 && (
        <details className="cartao p-5">
          <summary className="cursor-pointer text-[15px] font-semibold text-slate-900">Itens da NF ({itens.length})</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="tabela">
              <thead><tr><th>#</th><th>Código</th><th>Descrição</th><th className="text-right">Qtd.</th><th>Un.</th><th className="text-right">Vl. total</th></tr></thead>
              <tbody>{itens.map((i) => (
                <tr key={i.n}><td>{i.n}</td><td>{i.codigo}</td><td className="min-w-72">{i.descricao}</td><td className="text-right tabular-nums">{numero(i.qtd, Number.isInteger(i.qtd) ? 0 : 2)}</td><td>{i.un}</td><td className="text-right tabular-nums">{moeda(i.vTotal)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}

      {/* fornecedor: dados da entrega e o horário */}
      {editavel && (
        <div className="cartao border-l-4 border-l-marinha p-5">
          <h2 className="text-[15px] font-semibold text-slate-900">{a.status === "rascunho" ? "Dados da entrega e horário" : "Alterar dados ou horário"}</h2>
          {a.status === "confirmado" && <p className="mt-1 text-xs text-amber-700">Mudar o horário de uma entrega confirmada devolve o agendamento para a conferência do Depósito.</p>}
          <FormAcao acao={acaoEnviarAgendamento} botao={a.status === "rascunho" ? "Enviar para conferência" : a.status === "confirmado" ? "Salvar alterações" : "Reenviar para conferência"} className="mt-3 space-y-4">
            <input type="hidden" name="id" value={a.id} />
            <div className="grid gap-3 md:grid-cols-4">
              <label className="block"><span className="rotulo">Ordem de Compra (OC) *</span><input name="oc" defaultValue={a.oc ?? ""} required maxLength={60} className="campo" /></label>
              <label className="block"><span className="rotulo">Nº do processo *</span><input name="processo" defaultValue={a.processo ?? ""} required maxLength={60} className="campo" placeholder="na OC, pág. 1, canto superior direito" /></label>
              <fieldset><legend className="rotulo">Primeira entrega da OC? *</legend>
                <div className="flex gap-4 pt-2 text-sm">
                  <label className="flex items-center gap-1.5"><input type="radio" name="primeira_entrega" value="sim" required defaultChecked={a.status !== "rascunho" && a.primeira_entrega} /> Sim</label>
                  <label className="flex items-center gap-1.5"><input type="radio" name="primeira_entrega" value="nao" required defaultChecked={a.status !== "rascunho" && !a.primeira_entrega} /> Não</label>
                </div>
              </fieldset>
              <label className="block"><span className="rotulo">Data de emissão do laudo *</span><input name="laudo_emissao" type="date" defaultValue={(a.laudo_emissao ?? "")} required max={hoje} className="campo" /></label>
              <label className="block"><span className="rotulo">Volumes (caixas)</span><input name="volumes" type="number" min={1} defaultValue={a.volumes ?? ""} className="campo" /></label>
              <label className="block"><span className="rotulo">Peso total (kg)</span><input name="peso_kg" inputMode="decimal" defaultValue={a.peso_kg ?? ""} className="campo" /></label>
              <label className="block md:col-span-2"><span className="rotulo">Veículo / transportadora</span><input name="veiculo" defaultValue={a.veiculo ?? ""} maxLength={120} className="campo" placeholder="ex.: caminhão baú, placa ABC1D23, Transportadora X" /></label>
              <label className="block"><span className="rotulo">Nome para contato</span><input name="contato_nome" defaultValue={a.contato_nome ?? ""} maxLength={120} className="campo" /></label>
              <label className="block"><span className="rotulo">E-mail para contato *</span><input name="contato_email" type="email" defaultValue={a.contato_email ?? ""} required maxLength={120} className="campo" /></label>
              <label className="block md:col-span-4"><span className="rotulo">Observações</span><input name="obs" defaultValue={a.obs ?? ""} maxLength={1000} className="campo" placeholder="ex.: entrega parcial da OC; material paletizado" /></label>
            </div>
            <fieldset>
              <legend className="rotulo">Data e horário da entrega * <span className="font-normal normal-case text-slate-500">(a partir de {cfg.antecedencia} dia(s) de antecedência; vagas livres)</span></legend>
              {vagas.length === 0 ? <p className="text-sm text-red-700">Não há horários livres nos próximos {cfg.horizonte} dias. Procure o Depósito.</p> : (
                <div className="mt-1 grid max-h-96 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {vagas.map((d) => (
                    <div key={d.data} className="rounded-lg border border-slate-200 p-2">
                      <p className="text-xs font-semibold text-slate-700">{diaFmt(d.data)}</p>
                      <div className="mt-1 space-y-1">
                        {d.janelas.filter((j) => j.livres > 0).map((j) => (
                          <label key={j.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-slate-50 has-[:checked]:bg-marinha has-[:checked]:text-white">
                            <input type="radio" name="janela" value={`${d.data}|${j.id}`} required defaultChecked={atual === `${d.data}|${j.id}`} />
                            {j.inicio}–{j.fim} <span className="ml-auto text-[11px] opacity-70">{j.livres} vaga(s)</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </fieldset>
          </FormAcao>
        </div>
      )}

      {/* Depósito: conferência prévia */}
      {analista && ["solicitado", "ajustes", "confirmado"].includes(a.status) && (
        <div className="cartao border-l-4 border-l-amber-500 p-5">
          <h2 className="text-[15px] font-semibold text-slate-900">Conferência prévia do Depósito</h2>
          <p className="mb-3 mt-0.5 text-xs text-slate-500">Abra a NF, o laudo e as etiquetas acima, marque o que está conforme e confirme a data, ou peça ajustes ao fornecedor (ele corrige e reenvia).</p>
          <AnaliseAgendamento id={a.id} inicial={{ nf_ok: a.nf_ok, laudo_ok: a.laudo_ok, etiquetas_ok: a.etiquetas_ok }} janelas={opcoesAnalise} atual={atual || opcoesAnalise[0]?.valor || ""} />
        </div>
      )}

      {/* Pré-Recebimento: chegada */}
      {recebedor && a.status === "confirmado" && (
        <div className="cartao border-l-4 border-l-emerald-500 p-5">
          <h2 className="text-[15px] font-semibold text-slate-900">Chegada da entrega</h2>
          <p className="mb-3 mt-0.5 text-xs text-slate-500">Quando o fornecedor chegar: confirme a chegada. A NF é cadastrada no Pré Recebimento (com a NF, o laudo e as etiquetas nos documentos) e segue o trâmite normal: conferência, TAV e assinaturas.</p>
          <ChegadaAgendamento id={a.id} numero={a.numero_nf} />
        </div>
      )}

      {aberto && (fornecedor || analista) && (
        <details className="cartao p-5">
          <summary className="cursor-pointer text-sm font-semibold text-red-700">Cancelar este agendamento</summary>
          <FormAcao acao={acaoCancelarAgendamento} botao="Cancelar agendamento" classeBotao="botao-perigo h-9 text-sm" className="mt-3 flex flex-wrap items-end gap-2" confirmar="Cancelar este agendamento? A vaga fica livre.">
            <input type="hidden" name="id" value={a.id} />
            <label className="block min-w-64 flex-1"><span className="rotulo">Motivo</span><input name="motivo" className="campo" maxLength={500} /></label>
          </FormAcao>
        </details>
      )}

      {/* conversa: o fornecedor e o Depósito tratam tudo por aqui, registrado */}
      <div className="cartao p-5" id="conversa">
        <h2 className="text-[15px] font-semibold text-slate-900">Conversa com {fornecedor ? "o Depósito" : "o fornecedor"}</h2>
        <p className="mt-0.5 text-xs text-slate-500">Dúvidas, ajustes e avisos sobre esta entrega são tratados por aqui: tudo fica registrado no agendamento.</p>
        {mensagens.length > 0 && (
          <ul className="mt-3 space-y-2">
            {mensagens.map((m) => {
              const minha = m.fornecedor === fornecedor;
              return (
                <li key={m.id} className={`flex ${minha ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${minha ? "rounded-br-sm bg-marinha text-white" : m.fornecedor ? "rounded-bl-sm bg-amber-50 text-slate-800 ring-1 ring-amber-200" : "rounded-bl-sm bg-slate-100 text-slate-800"}`}>
                    <p className="whitespace-pre-wrap">{m.texto}</p>
                    <p className={`mt-1 text-[11px] ${minha ? "text-white/70" : "text-slate-500"}`}>{m.usuario_nome} · {dataHora(m.criado_em)}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {(fornecedor || u.papel === "admin" || u.papel === "interno") && <div className="mt-3"><MensagemAgendamento id={a.id} fornecedor={fornecedor} /></div>}
      </div>

      <div className="cartao p-5">
        <h2 className="text-[15px] font-semibold text-slate-900">Histórico</h2>
        <ol className="mt-3 space-y-2 border-l-2 border-slate-200 pl-4">
          {a.eventos.filter((e) => !e.mensagem).map((e) => (
            <li key={e.id} className="text-sm">
              <p className="text-slate-800">{e.texto}</p>
              <p className="text-xs text-slate-400">{dataHora(e.criado_em)} · {e.usuario_nome}{e.fornecedor ? " (fornecedor)" : ""}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
