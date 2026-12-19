"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { acaoReverificarEtiquetas } from "@/app/acoes/agendamento";
import type { Leitura } from "@/lib/gs1";

/** O Depósito verifica de novo os PDFs de etiquetas já enviados (lidos juntos no navegador) e guarda o resultado. */
export function ReverificarEtiquetas({ agendamentoId, arquivoIds, rotulo }: { agendamentoId: number; arquivoIds: number[]; rotulo: string }) {
  const [msg, setMsg] = useState("");
  const [rodando, setRodando] = useState(false);
  const router = useRouter();

  async function verificar() {
    setRodando(true); setMsg("Abrindo o PDF…");
    try {
      const { lerCodigosDoPdf } = await import("@/lib/ler-codigos");
      const leituras: Leitura[] = [];
      for (const [k, arquivoId] of arquivoIds.entries()) {
        const prefixo = arquivoIds.length > 1 ? `Arquivo ${k + 1} de ${arquivoIds.length}: ` : "";
        const resp = await fetch(`/api/agendamentos/arquivos/${arquivoId}`);
        if (!resp.ok) throw new Error("Não foi possível abrir o PDF das etiquetas.");
        const lidas = await lerCodigosDoPdf(await resp.arrayBuffer(), (p, t) => setMsg(`${prefixo}lendo a página ${p} de ${t}…`));
        leituras.push(...(arquivoIds.length > 1 ? lidas.map((l) => ({ ...l, arquivo: k + 1 })) : lidas));
      }
      const r = await acaoReverificarEtiquetas(agendamentoId, leituras);
      if (r.erro) throw new Error(r.erro);
      setMsg("");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Não foi possível verificar as etiquetas.");
    } finally {
      setRodando(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={verificar} disabled={rodando} className="text-xs font-semibold text-marinha underline disabled:opacity-50">{rodando ? "Verificando…" : rotulo}</button>
      {msg && <span className="text-xs text-slate-600">{msg}</span>}
    </span>
  );
}
