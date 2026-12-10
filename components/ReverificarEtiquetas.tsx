"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { acaoReverificarEtiquetas } from "@/app/acoes/agendamento";

/** O Depósito verifica de novo o PDF de etiquetas já enviado (lido no navegador) e guarda o resultado. */
export function ReverificarEtiquetas({ agendamentoId, arquivoId, rotulo }: { agendamentoId: number; arquivoId: number; rotulo: string }) {
  const [msg, setMsg] = useState("");
  const [rodando, setRodando] = useState(false);
  const router = useRouter();

  async function verificar() {
    setRodando(true); setMsg("Abrindo o PDF…");
    try {
      const resp = await fetch(`/api/agendamentos/arquivos/${arquivoId}`);
      if (!resp.ok) throw new Error("Não foi possível abrir o PDF das etiquetas.");
      const { lerCodigosDoPdf } = await import("@/lib/ler-codigos");
      const leituras = await lerCodigosDoPdf(await resp.arrayBuffer(), (p, t) => setMsg(`Lendo a página ${p} de ${t}…`));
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
