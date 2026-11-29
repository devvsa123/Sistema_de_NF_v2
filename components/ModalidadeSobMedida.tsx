"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoModalidadeSobMedida } from "@/app/acoes/documentos";

type Modalidade = "tramitar" | "assinado";
const ROTULO: Record<Modalidade, string> = {
  tramitar: "Tramitar o certificado para assinaturas",
  assinado: "Certificado já assinado",
};
const DICA: Record<Modalidade, string> = {
  tramitar: "Estocagem → Perícia → Fiel de Suprimentos → Gestor (serviço: só a Estocagem)",
  assinado: "Já tem as assinaturas da Estocagem e da Perícia: só faltam Fiel de Suprimentos → Gestor",
};

/** Escolha da modalidade do certificado da NF sob medida (Controle ou administrador). */
export function ModalidadeSobMedida({ notaId, atual, compacto }: { notaId: number; atual: Modalidade | null; compacto?: boolean }) {
  const [alterando, setAlterando] = useState(!atual);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();

  function escolher(m: Modalidade) {
    if (atual && m !== atual && !window.confirm(`Mudar a modalidade para “${ROTULO[m]}”?`)) return;
    setErro("");
    iniciar(async () => {
      const r = await acaoModalidadeSobMedida(notaId, m);
      if (r.erro) { setErro(r.erro); return; }
      setAlterando(false);
      router.refresh();
    });
  }

  if (!alterando && atual)
    return (
      <span className="inline-flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-violet-100 px-1.5 py-0.5 font-semibold text-violet-800" title={DICA[atual]}>{ROTULO[atual]}</span>
        <button type="button" className="font-medium text-marinha hover:underline" onClick={() => setAlterando(true)}>alterar</button>
      </span>
    );

  return (
    <div className="space-y-1">
      {!compacto && <p className="text-xs font-semibold text-slate-700">Modalidade do certificado{atual ? "" : " — escolha para a NF seguir"}:</p>}
      <div className="flex flex-wrap gap-2">
        {(["tramitar", "assinado"] as Modalidade[]).map((m) => (
          <button key={m} type="button" disabled={pendente} onClick={() => escolher(m)} title={DICA[m]}
            className={`${m === atual ? "botao" : "botao-sec"} h-8 px-3 text-xs`}>
            {ROTULO[m]}
          </button>
        ))}
        {atual && <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => setAlterando(false)}>cancelar</button>}
      </div>
      {!compacto && <p className="text-[11px] text-slate-500">Tramitar: {DICA.tramitar}. Já assinado: {DICA.assinado.toLowerCase()}.</p>}
      {erro && <p role="alert" className="text-xs text-red-700">{erro}</p>}
    </div>
  );
}
