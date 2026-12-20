"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export type AbaFila = { chave: string; nome: string; href: string; contagem: number; prio?: number; vez?: number };

// Trocar de etapa é a mesma rota mudando o parâmetro (?aba=), então o
// loading.tsx não dispara e o clique ficava sem resposta visual até a página
// inteira voltar. Aqui o chip clicado destaca na hora (estado otimista) e a
// área abaixo esmaece enquanto a nova etapa carrega; o restante da tela fica.
export function AbasFila({ abas, atual, children }: { abas: AbaFila[]; atual: string; children: ReactNode }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [otimista, setOtimista] = useState(atual);
  // quando a navegação conclui (ou o usuário usa voltar/avançar), volta a valer a aba da URL
  useEffect(() => setOtimista(atual), [atual]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {abas.map((a) => {
          const ativa = a.chave === otimista;
          return (
            <a
              key={a.chave}
              href={a.href}
              aria-current={ativa ? "page" : undefined}
              // pré-busca só na intenção (passar o mouse/focar): buscar todas as
              // etapas de uma vez geraria uma consulta de fila por etapa à toa
              onMouseEnter={() => router.prefetch(a.href)}
              onFocus={() => router.prefetch(a.href)}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // abrir em nova aba continua funcionando
                e.preventDefault();
                if (a.chave === atual && !pendente) return;
                setOtimista(a.chave);
                iniciar(() => router.push(a.href, { scroll: false }));
              }}
              className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-inset transition ${
                ativa ? "bg-marinha text-white ring-marinha" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"
              }`}
            >
              {a.nome}
              <span className={`ml-2 rounded-full px-1.5 text-xs ${ativa ? "bg-white/20" : "bg-slate-100 text-slate-600"}`}>{a.contagem}</span>
              {!!a.prio && <span title="Prioridades do administrador para este setor" className="ml-1 rounded-full bg-amber-500 px-1.5 text-xs text-white">⚡ {a.prio}</span>}
              {!!a.vez && <span title="NF sob medida aguardando este setor (assinatura do certificado ou, no Controle, a escolha da modalidade)" className="ml-1 rounded-full bg-violet-600 px-1.5 text-xs text-white">✍ {a.vez}</span>}
              {pendente && ativa && <span aria-hidden className="ml-2 inline-block h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white align-[-2px]" />}
            </a>
          );
        })}
      </div>
      <div aria-busy={pendente} className={`space-y-4 transition-opacity ${pendente ? "pointer-events-none opacity-50" : ""}`}>
        {children}
      </div>
    </div>
  );
}
