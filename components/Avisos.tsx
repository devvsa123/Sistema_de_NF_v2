"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoCiente, acaoNotificacoes, type AvisoTela } from "@/app/acoes/mencoes";
import type { Notificacao } from "@/lib/notificacoes";
import { dataHora } from "@/lib/format";
import { JanelaComentarios } from "./ComentariosNota";

const INTERVALO = 180_000; // 3 min, aba aberta e visível; com a aba escondida não consulta e ao voltar o foco consulta na hora (cada consulta é uma execução na Vercel — intervalo maior para caber no limite de CPU do plano)

function bipe() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.18].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.15);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.16);
    });
  } catch { /* navegador sem áudio */ }
}

const CHAVE_VISTOS = "nf-avisos-vistos";
const lerVistos = () => { try { return new Set<string>(JSON.parse(sessionStorage.getItem(CHAVE_VISTOS) ?? "[]")); } catch { return new Set<string>(); } };
const guardarVistos = (v: Set<string>) => { try { sessionStorage.setItem(CHAVE_VISTOS, JSON.stringify([...v].slice(-300))); } catch { /* sem armazenamento */ } };

const ICONE_OUTRO: Record<Notificacao["tipo"], string> = { cadastro: "🏢", agendamento: "📦", mensagem: "💬", novidade: "📦" };

/**
 * Sino de notificações (com o total em vermelho) e o aviso em destaque: abre ao entrar no sistema e quando chega
 * algo novo — mensagens em que a pessoa foi marcada, pedidos de acesso de fornecedores e novidades dos agendamentos.
 */
export function Avisos({ fornecedor = false }: { fornecedor?: boolean }) {
  const [itens, setItens] = useState<AvisoTela[]>([]);
  const [totalMarc, setTotalMarc] = useState(0);
  const [outros, setOutros] = useState<Notificacao[]>([]);
  const [aberto, setAberto] = useState(false);
  const [sino, setSino] = useState(false);
  const [respondendo, setRespondendo] = useState<AvisoTela | null>(null);
  const [pendente, iniciar] = useTransition();
  const primeira = useRef(true);
  const router = useRouter();
  const total = totalMarc + outros.length;

  const atualizar = useCallback(async () => {
    try {
      const r = await acaoNotificacoes();
      setItens(r.marcacoes.itens);
      setTotalMarc(r.marcacoes.total);
      setOutros(r.outros);
      // abre em destaque quando aparece algo que a pessoa ainda não viu nesta sessão
      const vistos = lerVistos();
      const chaves = [...r.marcacoes.itens.map((a) => `m:${a.id}`), ...r.outros.map((o) => o.chave)];
      const novos = chaves.filter((c) => !vistos.has(c));
      if (novos.length) {
        setAberto(true);
        if (!primeira.current) bipe();
        novos.forEach((c) => vistos.add(c));
        guardarVistos(vistos);
      }
      primeira.current = false;
      if (!r.marcacoes.total && !r.outros.length) setAberto(false);
    } catch { /* sem conexão: tenta de novo no próximo ciclo */ }
  }, []);

  useEffect(() => {
    const primeira = setTimeout(atualizar, 0);
    const t = setInterval(() => { if (document.visibilityState === "visible") void atualizar(); }, INTERVALO);
    const foco = () => document.visibilityState === "visible" && atualizar();
    document.addEventListener("visibilitychange", foco);
    return () => { clearTimeout(primeira); clearInterval(t); document.removeEventListener("visibilitychange", foco); };
  }, [atualizar]);

  // título da aba piscando enquanto houver mensagens sem ciente
  useEffect(() => {
    if (!total) return;
    const original = document.title.replace(/^\(\d+\) .*? · /, "");
    let ligado = false;
    const t = setInterval(() => {
      ligado = !ligado;
      document.title = ligado ? `(${total}) Notificações · ${original}` : original;
    }, 1500);
    return () => { clearInterval(t); document.title = original; };
  }, [total]);

  function ciente(ids: number[]) {
    iniciar(async () => {
      await acaoCiente(ids);
      await atualizar();
      router.refresh();
    });
  }

  const sinoSvg = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden>
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );

  return (
    <>
      {/* sino no alto da tela: total em vermelho e, ao clicar, o resumo */}
      <div className="fixed right-3 top-1 z-40 lg:right-6 lg:top-2.5 print:hidden">
        <button type="button" onClick={() => setSino((v) => !v)} aria-label={total ? `${total} notificação(ões)` : "Sem notificações"} aria-expanded={sino}
          className={`relative rounded-full p-2 transition ${total ? "text-white lg:text-slate-700" : "text-slate-300 lg:text-slate-400"} hover:bg-white/10 lg:hover:bg-slate-100`}>
          {sinoSvg}
          {total > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white">
              {total > 99 ? "99+" : total}
            </span>
          )}
        </button>
        {sino && (
          <>
            <div className="fixed inset-0 z-0" onClick={() => setSino(false)} aria-hidden />
            <div role="dialog" aria-label="Notificações" className="absolute right-0 z-10 mt-2 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-800 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <p className="text-sm font-bold">Notificações</p>
                {total > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{total}</span>}
              </div>
              {!total ? <p className="px-4 py-6 text-center text-sm text-slate-500">{fornecedor ? "Não há nenhuma notificação." : "Nada pendente por aqui. 🎉"}</p> : (
                <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
                  {totalMarc > 0 && (
                    <li>
                      <button type="button" className="w-full px-4 py-3 text-left hover:bg-slate-50" onClick={() => { setSino(false); setAberto(true); }}>
                        <p className="text-sm font-semibold">🔔 {totalMarc} mensagem(ns) em que você foi marcado</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{itens.slice(0, 2).map((a) => `NF ${a.numero}: ${a.texto}`).join(" · ")}</p>
                        <p className="mt-1 text-xs font-medium text-marinha">Ler e dar ciente →</p>
                      </button>
                    </li>
                  )}
                  {outros.map((o) => (
                    <li key={o.chave}>
                      <Link href={o.href} onClick={() => setSino(false)} className="block px-4 py-3 hover:bg-slate-50">
                        <p className="text-sm font-semibold">{ICONE_OUTRO[o.tipo]} {o.titulo}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{o.texto}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{dataHora(o.em)}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>

      {aberto && total > 0 && !respondendo && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-3 sm:p-6 print:hidden" role="presentation">
          <div role="alertdialog" aria-modal="true" aria-labelledby="avisos-titulo" className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl ring-4 ring-red-500/40">
            <div className="flex items-center gap-3 bg-red-600 px-5 py-4 text-white">
              <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/30" />
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="relative h-6 w-6" aria-hidden>
                  <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
              </span>
              <div>
                <h2 id="avisos-titulo" className="text-lg font-bold">Você tem {total} notificação(ões)</h2>
                <p className="text-sm text-red-100">{fornecedor ? "Novidades do Depósito sobre as suas entregas." : <>{totalMarc ? "Leia as mensagens e dê ciente ou responda. " : ""}Os demais avisos saem sozinhos quando você resolve.</>}</p>
              </div>
            </div>

            <ol className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
              {itens.map((a) => (
                <li key={a.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm">
                      <Link href={`/notas/${a.notaId}`} onClick={() => setAberto(false)} className="font-bold text-marinha hover:underline">NF {a.numero}</Link>
                      <span className="text-slate-500"> · {a.empresa} · {a.etapa}</span>
                    </p>
                    <span className="text-xs text-slate-500">{dataHora(a.em)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    De <strong className="text-slate-800">{a.autor}</strong>
                    {a.setor ? <> para o setor <strong className="text-amber-800">{a.setor}</strong></> : " para você"}
                    {a.marcados && <span className="text-slate-400"> ({a.marcados})</span>}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap rounded-lg border-l-4 border-red-500 bg-red-50/60 px-3 py-2 text-[15px] text-slate-900">{a.texto}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className="botao h-8 px-3 text-xs" disabled={pendente} onClick={() => ciente([a.id])}>Ciente</button>
                    <button type="button" className="botao-sec h-8 px-3 text-xs" onClick={() => setRespondendo(a)}>Responder</button>
                    <Link href={`/notas/${a.notaId}`} onClick={() => setAberto(false)} className="botao-sec h-8 px-3 text-xs">Abrir NF</Link>
                  </div>
                </li>
              ))}
              {totalMarc > itens.length && <li className="px-5 py-3 text-center text-sm text-slate-500">e mais {totalMarc - itens.length} em <Link href="/mensagens" className="font-medium text-marinha underline" onClick={() => setAberto(false)}>Mensagens</Link></li>}
              {outros.map((o) => (
                <li key={o.chave} className="flex flex-wrap items-start justify-between gap-3 bg-amber-50/40 px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">{ICONE_OUTRO[o.tipo]} {o.titulo}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{o.texto}</p>
                    <p className="mt-1 text-xs text-slate-500">{dataHora(o.em)}</p>
                  </div>
                  <Link href={o.href} onClick={() => setAberto(false)} className="botao h-8 shrink-0 px-3 text-xs">{o.tipo === "cadastro" ? "Analisar pedido" : "Abrir"}</Link>
                </li>
              ))}
            </ol>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              {totalMarc > 0 ? <Link href="/mensagens" onClick={() => setAberto(false)} className="text-sm font-medium text-marinha hover:underline">Ver todas as mensagens</Link> : <span />}
              <div className="flex gap-2">
                <button type="button" className="botao-sec" onClick={() => setAberto(false)}>Ver depois</button>
                {itens.length > 0 && <button type="button" className="botao" disabled={pendente} onClick={() => ciente(itens.map((a) => a.id))}>Ciente de todas as mensagens</button>}
              </div>
            </div>
          </div>
        </div>
      )}

      {respondendo && (
        <JanelaComentarios
          id={respondendo.notaId} numero={respondendo.numero} foco="comentar"
          marcadosIniciais={respondendo.autorId ? [`u:${respondendo.autorId}`] : []}
          fechar={() => { setRespondendo(null); atualizar(); }}
          aoRegistrar={() => { atualizar(); router.refresh(); }}
        />
      )}
    </>
  );
}
