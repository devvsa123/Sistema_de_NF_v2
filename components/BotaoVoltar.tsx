"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

// Pilha das últimas rotas internas visitadas nesta aba (sessionStorage).
// Serve só para o "Voltar" saber se existe uma página anterior do próprio
// sistema para onde o histórico do navegador pode retornar — é o retorno
// pelo histórico que preserva filtros, página e posição de rolagem da lista.
const CHAVE = "nf-pilha-rotas";

function lerPilha(): string[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(CHAVE) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Registra cada rota interna visitada. Montado uma vez no layout do app. */
export function RegistrarRota() {
  const caminho = usePathname();
  const busca = useSearchParams().toString();
  useEffect(() => {
    const url = busca ? `${caminho}?${busca}` : caminho;
    const pilha = lerPilha();
    if (pilha[pilha.length - 1] === url) return;
    // voltou pelo histórico: a rota atual é a penúltima registrada
    if (pilha[pilha.length - 2] === url) pilha.pop();
    else pilha.push(url);
    try {
      sessionStorage.setItem(CHAVE, JSON.stringify(pilha.slice(-20)));
    } catch {
      // sem sessionStorage (modo restrito), o Voltar usa o destino fixo
    }
  }, [caminho, busca]);
  return null;
}

/**
 * "Voltar" do detalhe da NF. Se a página anterior desta aba é a lista de
 * origem (fila, pesquisa, mapas...), retorna pelo histórico do navegador,
 * igual ao botão voltar — preservando filtros, página e rolagem. Se o
 * detalhe foi aberto direto (link externo, nova aba), segue o destino fixo
 * de sempre (href), que já carrega os filtros no parâmetro volta.
 * Depois de tramitar, as ações chamam revalidatePath("/", "layout"), então
 * a lista retornada pelo histórico é buscada de novo, sem mostrar dado velho.
 */
export function BotaoVoltar({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <a
      href={href}
      className="text-sm font-medium text-marinha hover:underline"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const pilha = lerPilha();
        const anterior = pilha[pilha.length - 2];
        if (!anterior) return;
        try {
          const destino = new URL(href, window.location.origin);
          const origem = new URL(anterior, window.location.origin);
          if (origem.pathname !== destino.pathname) return;
        } catch {
          return;
        }
        e.preventDefault();
        router.back();
      }}
    >
      ← {children}
    </a>
  );
}
