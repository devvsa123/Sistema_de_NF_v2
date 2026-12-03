"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoCienciaAgendamento, acaoConversa, acaoEnviarMensagemChat } from "@/app/acoes/agendamento";
import type { MensagemChat } from "@/lib/agendamento";
import { mensagemDeErro } from "@/lib/erro-tela";

const ATALHOS_FORNECEDOR = ["Preciso mudar a data da entrega", "Tenho uma dúvida sobre as etiquetas", "Tenho uma dúvida sobre o laudo", "A entrega vai atrasar"];

const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * Chat do agendamento, no estilo do atendimento das lojas na internet: o fornecedor fala com o Depósito por aqui
 * (sem telefone) e tudo fica registrado. A conversa se atualiza sozinha.
 */
export function ChatAgendamento({ id, inicial, souFornecedor, podeEscrever, titulo, subtitulo, alto = false, ciencia: cienciaInicial = null }: {
  id: number; inicial: MensagemChat[]; souFornecedor: boolean; podeEscrever: boolean; titulo: string; subtitulo?: string; alto?: boolean;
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

  // ao abrir a conversa (e quando chega mensagem nova) ela é marcada como lida: atualiza o contador do menu e o sino
  useEffect(() => { const t = setTimeout(() => router.refresh(), 800); return () => clearTimeout(t); }, [id, router]);
  useEffect(() => {
    if (msgs.length > vistas.current) { vistas.current = msgs.length; router.refresh(); }
  }, [msgs.length, router]);

  useEffect(() => {
    const t = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try { const r = await acaoConversa(id); setMsgs(r.mensagens); } catch { /* tenta no próximo ciclo */ }
    }, 10_000);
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
        setMsgs(r.mensagens ?? []); setTexto("");
      } catch (e) { setErro(mensagemDeErro(e)); }
    });
  }

  // Depósito: a última mensagem é do fornecedor e ninguém deu ciência depois dela
  const ultima = msgs[msgs.length - 1];
  const aguardando = !souFornecedor && !!ultima?.fornecedor && !(ciencia && ciencia.em >= ultima.em);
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
          <div className="flex items-end gap-2">
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={2000} rows={2}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }}
              placeholder={souFornecedor ? "Escreva para o Depósito…" : "Escreva para o fornecedor…"} aria-label="Mensagem"
              className="campo min-h-11 flex-1 resize-none py-2" />
            <button type="button" className="botao h-11 px-4" disabled={pendente || !texto.trim()} onClick={() => enviar()}>{pendente ? "…" : "Enviar"}</button>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-400">Enter envia · Shift+Enter quebra a linha</p>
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
