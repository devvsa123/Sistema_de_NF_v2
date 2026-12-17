import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { conversas, mensagensDoAgendamento, NOME_STATUS_AG, obterAgendamento, podeAnalisarAgendamento } from "@/lib/agendamento";
import { Cabecalho } from "@/components/ui";
import { ChatAgendamento } from "@/components/ChatAgendamento";
import { sugestoesDoAgendamento } from "@/lib/respostas";
import { SeloAgendamento } from "@/components/SeloAgendamento";
import { FormAcao } from "@/components/FormAcao";
import { acaoExcluirAgendamento } from "@/app/acoes/agendamento";
import { AbasAtendimento } from "@/components/AbasAtendimento";

export const metadata = { title: "Atendimento aos fornecedores" };

const quando = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * Atendimento: as conversas dos agendamentos numa caixa de entrada, como o suporte das lojas na internet.
 * À esquerda, as conversas (as que esperam resposta em destaque); à direita, a conversa escolhida.
 */
export default async function Atendimento({ searchParams }: PageProps<"/agendamentos/atendimento">) {
  const u = await exigirUsuario();
  const fornecedor = u.papel === "empresa";
  const atende = await podeAnalisarAgendamento(u);
  if (!fornecedor && u.papel === "interno" && !atende) redirect("/agendamentos");
  const lista = await conversas(u);
  const sp = await searchParams;
  const pedido = Number(sp.id) || lista[0]?.id || 0;
  const [a, msgs] = pedido ? await Promise.all([obterAgendamento(u, pedido), mensagensDoAgendamento(u, pedido)]) : [null, null];
  const sugestoes = a && atende ? await sugestoesDoAgendamento(a) : [];
  // fornecedor: destaque para resposta do Depósito ainda não vista; Depósito: conversa esperando resposta
  const esperando = (c: (typeof lista)[number]) => (fornecedor ? c.naoLidas > 0 && c.id !== pedido : c.aguardando);

  return (
    <div className="space-y-4">
      <Cabecalho titulo={fornecedor ? "Conversas com o Depósito" : "Atendimento aos fornecedores"}
        descricao={fornecedor ? "Suas conversas com o Depósito sobre cada entrega. Para começar uma conversa, abra o agendamento e use “Fale com o Depósito”."
          : "Conversas dos fornecedores sobre os agendamentos. Em destaque, as que esperam resposta. Tudo fica no histórico do agendamento e da NF."}>
        {atende && <Link href="/agendamentos/respostas" className="botao-sec">📋 Respostas prontas</Link>}
        {atende && <Link href="/comunicados?nova=1" className="botao-sec">✉️ Mensagem a uma empresa</Link>}
      </Cabecalho>
      {atende && <AbasAtendimento ativa="agendamentos" />}
      {lista.length === 0 ? (
        <div className="cartao px-6 py-12 text-center text-sm text-slate-500">Nenhuma conversa ainda.{fornecedor && <> Abra um <Link href="/agendamentos" className="font-medium text-marinha underline">agendamento</Link> e use “Fale com o Depósito”.</>}</div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <ul className="cartao max-h-[75vh] divide-y divide-slate-100 overflow-y-auto">
            {lista.map((c) => (
              <li key={c.id}>
                <Link href={`/agendamentos/atendimento?id=${c.id}`} className={`block px-4 py-3 hover:bg-slate-50 ${c.id === pedido ? "bg-sky-50" : ""}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-slate-900">{fornecedor ? `NF ${c.numero_nf}` : c.empresa}</p>
                    <span className="shrink-0 text-[11px] text-slate-400">{quando(c.em)}</span>
                  </div>
                  <p className="text-xs text-slate-500">{fornecedor ? `Entrega ${c.codigo}` : `NF ${c.numero_nf} · ${c.codigo}`} · {NOME_STATUS_AG[c.status]}</p>
                  <p className={`mt-0.5 line-clamp-2 text-sm ${esperando(c) ? "font-semibold text-slate-900" : "text-slate-600"}`}>{c.ultimaDoFornecedor === fornecedor ? "Você: " : ""}{c.ultima}</p>
                  {esperando(c) && <span className="mt-1 inline-block rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-slate-900">{fornecedor ? "Nova resposta do Depósito" : "Aguardando resposta"}</span>}
                </Link>
              </li>
            ))}
          </ul>
          {a && msgs ? (
            <div className="space-y-3">
              <div className="cartao flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{a.empresa_nome} · NF {a.numero_nf}</p>
                  <p className="text-xs text-slate-500">Entrega {a.codigo}{a.data ? ` · ${a.data.split("-").reverse().join("/")} ${a.inicio}–${a.fim}` : ""}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2"><SeloAgendamento status={a.status} /><Link href={`/agendamentos/${a.id}`} className="botao-sec h-9 text-sm">Abrir o agendamento</Link>
                  {u.papel === "admin" && (
                    <FormAcao acao={acaoExcluirAgendamento} botao="Excluir histórico" classeBotao="botao-perigo h-9 px-3 text-sm"
                      confirmar={`Excluir o agendamento ${a.codigo} (NF ${a.numero_nf}) com todo o histórico, a conversa e os arquivos? Não dá para desfazer.${a.nota_id ? " A NF continua no sistema, sem o histórico do agendamento." : ""}`}>
                      <input type="hidden" name="id" value={a.id} /><input type="hidden" name="voltar" value="atendimento" />
                    </FormAcao>
                  )}
                </div>
              </div>
              <ChatAgendamento key={a.id} id={a.id} inicial={msgs} sugestoes={sugestoes} souFornecedor={fornecedor} podeEscrever={fornecedor || atende} alto
                ciencia={!fornecedor && a.ciente_em ? { em: new Date(a.ciente_em).toISOString(), por: a.ciente_por ?? "" } : null}
                titulo={fornecedor ? "Fale com o Depósito" : `Conversa com ${a.empresa_nome}`} />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
