"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoMensagemAgendamento } from "@/app/acoes/agendamento";

/** Caixa de mensagem da conversa do agendamento (fornecedor ↔ Depósito). */
export function MensagemAgendamento({ id, fornecedor }: { id: number; fornecedor: boolean }) {
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  return (
    <form className="space-y-2" onSubmit={(e) => {
      e.preventDefault();
      setErro("");
      const f = new FormData(); f.set("id", String(id)); f.set("mensagem", texto);
      iniciar(async () => {
        const r = await acaoMensagemAgendamento({}, f);
        if (r.erro) { setErro(r.erro); return; }
        setTexto("");
        router.refresh();
      });
    }}>
      <textarea className="campo min-h-20" maxLength={2000} required value={texto} onChange={(e) => setTexto(e.target.value)}
        placeholder={fornecedor ? "Escreva para o Depósito (dúvidas, mudanças, avisos sobre a entrega)…" : "Escreva para o fornecedor…"} />
      <div className="flex flex-wrap items-center gap-3">
        <button className="botao h-9 text-sm" disabled={pendente || !texto.trim()}>{pendente ? "Enviando…" : "Enviar mensagem"}</button>
        {erro && <span role="alert" className="text-sm text-red-700">{erro}</span>}
      </div>
    </form>
  );
}
