"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoCienciaAgendamento, acaoConversa, acaoEnviarMensagemChat } from "@/app/acoes/agendamento";
import type { MensagemChat } from "@/lib/agendamento";
import type { SugestaoResposta } from "@/lib/respostas";
import Link from "next/link";
import { mensagemDeErro } from "@/lib/erro-tela";

const ATALHOS_FORNECEDOR = ["Preciso mudar a data da entrega", "Tenho uma dúvida sobre as etiquetas", "Tenho uma dúvida sobre o laudo", "A entrega vai atrasar"];

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * Chat do agendamento, no estilo do atendimento das lojas na internet: o fornecedor fala com o Depósito por aqui
 * (sem telefone) e tudo fica registrado. A conversa se atualiza sozinha.
 */
export function ChatAgendamento({ id, inicial, souFornecedor, podeEscrever, titulo, subtitulo, alto = false, ciencia: cienciaInicial = null, sugestoes = [] }: {
  id: number; inicial: MensagemChat[]; souFornecedor: boolean; podeEscrever: boolean; titulo: string; subtitulo?: string; alto?: boolean;
  sugestoes?: SugestaoResposta[]; // Depósito: respostas prontas (já preenchidas com os dados do agendamento)
  ciencia?: { em: string; por: string } | null; // Depósito: ciência dada à última mensagem do fornecedor (sem resposta)
}) {
  const [msgs, setMsgs] = useState(inicial);
  const [ciencia, setCiencia] = useState(cienciaInicial);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const fim = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const vistas = useRef(inicial.length);
  const caixa = useRef<HTMLTextAreaElement>(null);
  const [lista, setLista] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [deModelo, setDeModelo] = useState(false);

  // ao abrir a conversa (e quando chega mensagem nova) ela é marcada como lida: atualiza o contador do menu e o sino
  useEffect(() => { const t = setTimeout(() => router.refresh(), 800); return () => clearTimeout(t); }, [id, router]);
  useEffect(() => {
    if (msgs.length > vistas.current) { vistas.current = msgs.length; router.refresh(); }
  }, [msgs.length, router]);

  useEffect(() => {
    const t = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try { const r = await acaoConversa(id); setMsgs(r.mensagens); } catch { /* tenta no próximo ciclo */ }
    }, 45_000); // 45s e só com a aba visível: cada consulta é uma execução na Vercel (intervalo maior para caber no limite de CPU do plano)
    return () => clearInterval(t);
  }, [id]);
  useEffect(() => { fim.current?.scrollIntoView({ block: "nearest" }); }, [msgs.length]);

  function enviar(t = texto) {
    if (!t.trim()) return;
    setErro("");
    iniciar(async () => {
      try {
        const r = await acaoEnviarMensagemChat(id, t);
        if (r.erro) { setErro(r.erro); return; }
        setMsgs(r.mensagens ?? []); setTexto(""); setDeModelo(false);
      } catch (e) { setErro(mensagemDeErro(e)); }
    });
  }

  // Depósito: a última mensagem é do fornecedor e ninguém deu ciência depois dela
  const ultima = msgs[msgs.length - 1];
  const aguardando = !souFornecedor && !!ultima?.fornecedor && !(ciencia && ciencia.em >= ultima.em);
  // respostas prontas sugeridas pelas palavras das mensagens do fornecedor ainda sem resposta
  const semResposta: MensagemChat[] = [];
  for (let i = msgs.length - 1; i >= 0 && msgs[i].fornecedor; i--) semResposta.unshift(msgs[i]);
  const alvo = norm(semResposta.map((m) => m.texto).join(" "));
  const sugeridas = !souFornecedor && alvo
    ? sugestoes.map((r) => ({ r, n: r.palavras.filter((p) => alvo.includes(norm(p))).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3).map((x) => x.r)
    : [];
  const filtradas = sugestoes.filter((r) => !filtro || norm(`${r.titulo} ${r.texto}`).includes(norm(filtro)));
  function usar(r: SugestaoResposta) {
    if (texto.trim() && texto !== r.texto && !window.confirm("Trocar o texto que você já escreveu por esta resposta pronta?")) return;
    setTexto(r.texto); setDeModelo(true); setLista(false); setFiltro("");
    setTimeout(() => { caixa.current?.focus(); caixa.current?.setSelectionRange(0, 0); caixa.current?.scrollTo(0, 0); }, 0);
  }

  function darCiencia() {
    setErro("");
    iniciar(async () => {
      try {
        const r = await acaoCienciaAgendamento(id);
        if (r.erro) { setErro(r.erro); return; }
        setCiencia({ em: r.em!, por: r.por! }); router.refresh();
      } catch (e) { setErro(mensagemDeErro(e)); }
    });
  }

  return (
    <section id="conversa" className="cartao flex scroll-mt-20 flex-col overflow-hidden border-marinha/30">
      <div className="flex items-center gap-3 bg-marinha px-4 py-3 text-white">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg" aria-hidden>💬</span>
        <div className="min-w-0">
          <h2 className="text-sm font-bold">{titulo}</h2>
          <p className="text-[11px] text-white/75">{subtitulo ?? "Tudo o que for conversado fica registrado no agendamento."}</p>
        </div>
      </div>
      <div className={`flex-1 space-y-2 overflow-y-auto bg-slate-50 px-3 py-3 ${alto ? "h-[28rem]" : "h-72"}`} aria-live="polite">
        {msgs.length === 0 && (
          <div className="mx-auto mt-6 max-w-xs text-center text-sm text-slate-500">
            {souFornecedor ? <>Olá! 👋 Tem alguma dúvida sobre esta entrega? Escreva aqui que o Depósito responde por esta conversa.</> : "Nenhuma mensagem ainda."}
          </div>
        )}
        {msgs.map((m) => {
          const minha = m.fornecedor === souFornecedor;
          return (
            <div key={m.id} className={`flex ${minha ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm ${minha ? "rounded-br-sm bg-marinha text-white" : "rounded-bl-sm bg-white text-slate-800 ring-1 ring-slate-200"}`}>
                {!minha && <p className="mb-0.5 text-[11px] font-semibold text-marinha">{m.fornecedor ? m.autor : "Depósito"}{!m.fornecedor && m.autor !== "Depósito" && <span className="font-normal text-slate-400"> · {m.autor.replace(/ \(Depósito\)$/, "")}</span>}</p>}
                <p className="whitespace-pre-wrap">{m.texto}</p>
                <p className={`mt-1 text-right text-[10px] ${minha ? "text-white/70" : "text-slate-400"}`}>{hora(m.em)}</p>
              </div>
            </div>
          );
        })}
        {!souFornecedor && ciencia && ultima?.fornecedor && ciencia.em >= ultima.em && (
          <p className="text-center text-[11px] text-slate-500">✓ Ciente, sem resposta — {ciencia.por} · {hora(ciencia.em)} <span className="text-slate-400">(o fornecedor não vê)</span></p>
        )}
        <div ref={fim} />
      </div>
      {podeEscrever ? (
        <div className="border-t border-slate-200 bg-white p-3">
          {souFornecedor && msgs.length === 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {ATALHOS_FORNECEDOR.map((a) => (
                <button key={a} type="button" disabled={pendente} onClick={() => setTexto(a)} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200">{a}</button>
              ))}
            </div>
          )}
          {!souFornecedor && sugestoes.length > 0 && (
            <div className="mb-2 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {sugeridas.length > 0 && <span className="text-[11px] font-semibold text-amber-700">💡 Sugestão:</span>}
                {sugeridas.map((r) => (
                  <button key={r.id} type="button" disabled={pendente} onClick={() => usar(r)} title={r.texto.slice(0, 300)}
                    className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-300 hover:bg-amber-200">{r.titulo}</button>
                ))}
                <button type="button" onClick={() => setLista((v) => !v)} aria-expanded={lista}
                  className="ml-auto rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200">📋 Respostas prontas {lista ? "▴" : "▾"}</button>
              </div>
              {lista && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Procurar resposta…" aria-label="Procurar resposta pronta" className="campo mb-2 h-8 text-xs" autoFocus />
                  <ul className="max-h-56 space-y-1 overflow-y-auto">
                    {filtradas.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => usar(r)} className="w-full rounded-md bg-white px-2.5 py-1.5 text-left text-xs ring-1 ring-slate-200 hover:bg-blue-50 hover:ring-blue-300">
                          <span className="font-semibold text-slate-800">{r.titulo}</span>
                          <span className="mt-0.5 line-clamp-2 block text-slate-500">{r.texto.replace(/^Prezado fornecedor,\s*/, "")}</span>
                        </button>
                      </li>
                    ))}
                    {!filtradas.length && <li className="px-2 py-1 text-xs text-slate-500">Nenhuma resposta com esse texto.</li>}
                  </ul>
                  <Link href="/agendamentos/respostas" className="mt-2 inline-block text-[11px] font-medium text-marinha hover:underline">Criar e editar respostas prontas →</Link>
                </div>
              )}
            </div>
          )}
          {deModelo && <p className="mb-1 text-[11px] text-amber-700">Resposta pronta inserida: revise e ajuste antes de enviar.</p>}
          <div className="flex items-end gap-2">
            <textarea ref={caixa} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={4000} rows={Math.min(12, Math.max(2, texto.split("\n").length))}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !deModelo) { e.preventDefault(); enviar(); } }}
              placeholder={souFornecedor ? "Escreva para o Depósito…" : "Escreva para o fornecedor…"} aria-label="Mensagem"
              className="campo min-h-11 flex-1 resize-none py-2" />
            <button type="button" className="botao h-11 px-4" disabled={pendente || !texto.trim()} onClick={() => enviar()}>{pendente ? "…" : "Enviar"}</button>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-400">{deModelo ? "Resposta pronta: Enter quebra a linha · clique em Enviar" : "Enter envia · Shift+Enter quebra a linha"}</p>
            {aguardando && (
              <button type="button" disabled={pendente} onClick={darCiencia} title="Marca a mensagem como vista, sem precisar responder. Sai de “Aguardando resposta” até o fornecedor escrever de novo."
                className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">✓ Ciente, sem responder</button>
            )}
          </div>
          {erro && <p role="alert" className="mt-1 text-xs text-red-700">{erro}</p>}
        </div>
      ) : (
        <p className="border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">Só quem atende os fornecedores (marca “Atende fornecedores”) e o administrador geral respondem por aqui.</p>
      )}
    </section>
  );
}
