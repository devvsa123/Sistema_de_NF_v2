import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { podeAnalisarAgendamento } from "@/lib/agendamento";
import { abrirComunicado, empresasParaMensagem, listarComunicados } from "@/lib/comunicados";
import { Cabecalho } from "@/components/ui";
import { FormAcao } from "@/components/FormAcao";
import { NovoComunicado } from "@/components/NovoComunicado";
import { AbasAtendimento } from "@/components/AbasAtendimento";
import { acaoEncerrarComunicado, acaoResponderComunicado } from "@/app/acoes/comunicados";

export const metadata = { title: "Mensagens às empresas" };

const quando = (d: Date | string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const AVISO_EMAIL: Record<string, [string, string]> = {
  enviado: ["bg-emerald-50 text-emerald-800", "✉️ Mensagem enviada e e-mail automático enviado à empresa."],
  sem_destinatario: ["bg-amber-50 text-amber-900", "⚠️ Mensagem enviada, mas a empresa não tem e-mail cadastrado: ela verá a mensagem só quando entrar na ferramenta (no sino). Cadastre o e-mail no cadastro do usuário da empresa e reenvie em Usuários → Controle de e-mails."],
  erro: ["bg-red-50 text-red-800", "⚠️ Mensagem enviada na ferramenta, mas o e-mail automático falhou. Veja o erro e reenvie em Usuários → Controle de e-mails."],
  desativado: ["bg-amber-50 text-amber-900", "Mensagem enviada na ferramenta. O envio de e-mails está desligado (Admin → Agendamento)."],
};

/**
 * Mensagens do Depósito às empresas: o Depósito começa a conversa (geral ou sobre uma NF), a empresa responde uma vez a cada
 * mensagem do Depósito e o Depósito encerra (fica arquivada). Cada mensagem do Depósito vai também por e-mail.
 */
export default async function Comunicados({ searchParams }: PageProps<"/comunicados">) {
  const u = await exigirUsuario();
  const empresa = u.papel === "empresa";
  const atende = !empresa && (await podeAnalisarAgendamento(u));
  if (!empresa && !atende) redirect("/");
  const sp = await searchParams;
  const arquivadas = sp.arquivadas === "1";
  const nova = atende && sp.nova === "1";
  const lista = await listarComunicados(u, arquivadas);
  const pedido = nova ? 0 : Number(sp.id) || lista[0]?.id || 0;
  const aberta = pedido ? await abrirComunicado(u, pedido) : null;
  const empresas = nova ? await empresasParaMensagem() : [];
  const aviso = typeof sp.email === "string" ? AVISO_EMAIL[sp.email] : null;
  const q = (extra: string) => `/comunicados?${arquivadas ? "arquivadas=1&" : ""}${extra}`;

  return (
    <div className="space-y-4">
      <Cabecalho titulo={empresa ? "Mensagens do Depósito" : "Atendimento aos fornecedores"}
        descricao={empresa ? "Mensagens informativas do Depósito para a sua empresa. Você pode responder cada mensagem do Depósito uma vez; quando o Depósito encerra a conversa, ela vai para Arquivadas."
          : "Mensagens do Depósito às empresas, gerais ou sobre uma NF. Cada mensagem vai também por e-mail aos e-mails cadastrados da empresa. A empresa responde uma vez a cada mensagem sua; encerre a conversa quando o assunto estiver resolvido."}>
        {atende && <Link href="/comunicados?nova=1" className="botao">+ Nova mensagem</Link>}
      </Cabecalho>
      {atende && <AbasAtendimento ativa="empresas" />}

      {aviso && <p role="status" className={`rounded-lg px-3 py-2 text-sm ${aviso[0]}`}>{aviso[1]}</p>}
      {sp.enviada === "1" && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Resposta enviada ao Depósito.</p>}
      {sp.encerrada === "1" && <p role="status" className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">Conversa encerrada e arquivada.</p>}

      <div className="grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="cartao overflow-hidden">
          <div className="flex border-b border-slate-200 text-sm">
            <Link href="/comunicados" className={`flex-1 px-3 py-2 text-center ${!arquivadas ? "border-b-2 border-marinha font-semibold text-marinha" : "text-slate-500"}`}>Abertas</Link>
            <Link href="/comunicados?arquivadas=1" className={`flex-1 px-3 py-2 text-center ${arquivadas ? "border-b-2 border-marinha font-semibold text-marinha" : "text-slate-500"}`}>Arquivadas</Link>
          </div>
          {lista.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">{arquivadas ? "Nenhuma conversa arquivada." : empresa ? "Nenhuma mensagem do Depósito." : "Nenhuma conversa aberta."}</p>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
              {lista.map((c) => {
                const destaque = c.naoLida && c.id !== pedido;
                return (
                  <li key={c.id}>
                    <Link href={q(`id=${c.id}`)} className={`block px-4 py-3 hover:bg-slate-50 ${c.id === pedido ? "bg-sky-50" : ""}`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-slate-900">{empresa ? c.assunto : c.empresa_nome}</p>
                        <span className="shrink-0 text-[11px] text-slate-400">{quando(c.ultimaEm)}</span>
                      </div>
                      <p className="truncate text-xs text-slate-500">{empresa ? "" : `${c.assunto} · `}{c.numero_nf ? `NF ${c.numero_nf}` : "Geral"}</p>
                      <p className={`mt-0.5 line-clamp-2 text-sm ${destaque ? "font-semibold text-slate-900" : "text-slate-600"}`}>{c.ultimaDaEmpresa === empresa ? "Você: " : ""}{c.ultima}</p>
                      {destaque && <span className="mt-1 inline-block rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-slate-900">{empresa ? "Nova mensagem do Depósito" : "Resposta da empresa"}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {nova ? (
          <div className="cartao p-4">
            <h2 className="mb-3 font-semibold text-slate-900">Nova mensagem à empresa</h2>
            <NovoComunicado empresas={empresas} inicial={typeof sp.cnpj === "string" ? sp.cnpj : undefined} />
          </div>
        ) : aberta ? (
          <div className="cartao overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{aberta.c.assunto}</p>
                <p className="text-xs text-slate-500">
                  {!empresa && <>{aberta.c.empresa_nome} · </>}
                  {aberta.c.numero_nf ? (aberta.c.nota_id ? <Link href={`/notas/${aberta.c.nota_id}`} className="text-marinha underline">NF {aberta.c.numero_nf}</Link> : `NF ${aberta.c.numero_nf}`) : "Mensagem geral"}
                  {" · "}aberta em {quando(aberta.c.criado_em)}{!empresa && ` por ${aberta.c.criado_por}`}
                </p>
                {aberta.c.encerrado_em && <p className="mt-1 text-xs font-medium text-slate-600">🗄️ Encerrada em {quando(aberta.c.encerrado_em)}{!empresa && ` por ${aberta.c.encerrado_por}`} · arquivada</p>}
              </div>
              {atende && (
                aberta.c.encerrado_em ? (
                  <FormAcao acao={acaoEncerrarComunicado} botao="Reabrir conversa" classeBotao="botao-sec h-9 text-sm"><input type="hidden" name="id" value={aberta.c.id} /><input type="hidden" name="reabrir" value="1" /></FormAcao>
                ) : (
                  <FormAcao acao={acaoEncerrarComunicado} botao="Encerrar conversa" classeBotao="botao-sec h-9 text-sm" confirmar="Encerrar esta conversa? Ela vai para Arquivadas e a empresa não poderá mais responder (você pode reabrir depois).">
                    <input type="hidden" name="id" value={aberta.c.id} />
                  </FormAcao>
                )
              )}
            </div>
            <ul className="max-h-[60vh] space-y-3 overflow-y-auto px-4 py-4">
              {aberta.msgs.map((m) => {
                const minha = m.fornecedor === empresa;
                return (
                  <li key={m.id} className={`flex ${minha ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${minha ? "bg-marinha text-white" : "bg-slate-100 text-slate-900"}`}>
                      <p className={`mb-0.5 text-[11px] ${minha ? "text-sky-100" : "text-slate-500"}`}>{m.fornecedor ? (empresa ? "Você" : aberta.c.empresa_nome) : empresa ? "Depósito" : `${m.autor} (Depósito)`} · {quando(m.criado_em)}</p>
                      <p className="whitespace-pre-line break-words">{m.texto}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-slate-200 px-4 py-3">
              {aberta.c.encerrado_em ? (
                <p className="text-sm text-slate-500">Conversa encerrada pelo Depósito.</p>
              ) : empresa && !aberta.empresaPodeResponder ? (
                <p className="text-sm text-slate-500">Resposta enviada. Você poderá escrever de novo quando o Depósito enviar uma nova mensagem nesta conversa.</p>
              ) : (
                <FormAcao acao={acaoResponderComunicado} botao={empresa ? "Enviar resposta" : "Enviar (vai também por e-mail)"} className="space-y-2">
                  <input type="hidden" name="id" value={aberta.c.id} />
                  <textarea name="texto" required maxLength={4000} rows={3} className="campo font-[inherit]" placeholder={empresa ? "Escreva a sua resposta ao Depósito (uma resposta por mensagem do Depósito)." : "Escreva a mensagem à empresa."} />
                </FormAcao>
              )}
            </div>
          </div>
        ) : (
          <div className="cartao px-6 py-12 text-center text-sm text-slate-500">
            {atende ? <>Escolha uma conversa ou clique em <Link href="/comunicados?nova=1" className="font-medium text-marinha underline">+ Nova mensagem</Link>.</> : "Escolha uma mensagem."}
          </div>
        )}
      </div>
    </div>
  );
}
