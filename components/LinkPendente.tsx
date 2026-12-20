"use client";

import { useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

// Link de paginação com feedback imediato (mesma rota, só muda ?pagina=):
// mostra "Carregando…" enquanto a próxima página não chega.
export function LinkPendente({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  return (
    <a
      href={href}
      aria-busy={pendente}
      onMouseEnter={() => router.prefetch(href)}
      onFocus={() => router.prefetch(href)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (!pendente) iniciar(() => router.push(href, { scroll: false }));
      }}
      className={`${className ?? ""} ${pendente ? "pointer-events-none opacity-60" : ""}`}
    >
      {pendente ? "Carregando…" : children}
    </a>
  );
}
