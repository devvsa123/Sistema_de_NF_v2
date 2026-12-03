"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoSemLaudo } from "@/app/acoes/agendamento";
import { mensagemDeErro } from "@/lib/erro-tela";

/** Fornecedor: "esta entrega não exige laudo laboratorial" (o envio do laudo deixa de ser pedido; a declaração entra no passo 3). */
export function SemLaudo({ id, inicial }: { id: number; inicial: boolean }) {
  const [marcado, setMarcado] = useState(inicial);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  function mudar(v: boolean) {
    setErro("");
    iniciar(async () => {
      try {
        const r = await acaoSemLaudo(id, v);
        if (r.erro) { setErro(r.erro); return; }
        setMarcado(v); router.refresh();
      } catch (e) { setErro(mensagemDeErro(e)); }
    });
  }
  return (
    <div className="mt-2 border-t border-slate-100 pt-2">
      <label className="flex cursor-pointer items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-0.5" checked={marcado} disabled={pendente} onChange={(e) => mudar(e.target.checked)} />
        <span><strong>Esta entrega não exige laudo laboratorial</strong><span className="block text-xs text-slate-500">Só quando o Termo de Referência não pede laudo para os itens desta NF. Você confirma isso numa declaração no passo 3.</span></span>
      </label>
      {erro && <p role="alert" className="mt-1 text-xs text-red-700">{erro}</p>}
    </div>
  );
}
