"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoNaoCompareceu, acaoRegistrarChegadas } from "@/app/acoes/agendamento";

export type Chegada = { id: number; codigo: string; empresa: string; numero: string; oc: string; quando: string; atrasada: boolean; volumes: number | null };

/**
 * Pré-Recebimento: entregas confirmadas para hoje (e as atrasadas). Selecione as que chegaram e confirme:
 * cada NF é cadastrada no Pré Recebimento, com a NF, o laudo e as etiquetas nos documentos.
 */
export function ChegadasAgendadas({ itens }: { itens: Chegada[] }) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<{ ok: string[]; erros: string[] } | null>(null);
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  if (!itens.length)
    return msg && (msg.ok.length || msg.erros.length) ? (
      <section className="cartao space-y-1 px-4 py-3 text-sm">
        {msg.ok.map((m) => <p key={m} className="text-emerald-700">✔ {m}</p>)}
        {msg.erros.map((m) => <p key={m} className="text-red-700">{m}</p>)}
      </section>
    ) : null;
  const alternar = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <section className="cartao overflow-hidden border-emerald-300 ring-2 ring-emerald-200">
      <div className="bg-emerald-50 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">📦 Entregas agendadas para hoje ({itens.length})</h2>
        <p className="text-xs text-slate-500">Quando o fornecedor chegar, marque a entrega e confirme a chegada: a NF entra no Pré Recebimento com a NF, o laudo e as etiquetas nos documentos.</p>
      </div>
      <ul className="divide-y divide-slate-100">
        {itens.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <input type="checkbox" aria-label={`Selecionar entrega ${c.codigo}`} checked={sel.has(c.id)} onChange={() => alternar(c.id)} />
            <div className="min-w-0 flex-1 text-sm">
              <Link href={`/agendamentos/${c.id}`} className="font-mono font-semibold text-marinha hover:underline">{c.codigo}</Link>
              <span className="ml-2 font-semibold">NF {c.numero}</span>
              <span className="ml-2 text-slate-600">{c.empresa}</span>
              <span className="ml-2 text-xs text-slate-500">OC {c.oc || "—"} · {c.quando}{c.volumes ? ` · ${c.volumes} volume(s)` : ""}</span>
              {c.atrasada && <span className="ml-2 rounded bg-red-100 px-1.5 text-[10px] font-bold uppercase text-red-700">data já passou</span>}
            </div>
            <button type="button" className="text-xs font-medium text-red-700 hover:underline" disabled={pendente} onClick={() => {
              if (!window.confirm(`Registrar que a entrega ${c.codigo} (NF ${c.numero}) não compareceu?`)) return;
              iniciar(async () => { const r = await acaoNaoCompareceu(c.id); setMsg({ ok: [], erros: r.erro ? [r.erro] : [] }); router.refresh(); });
            }}>Não compareceu</button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3">
        <button type="button" className="botao h-9 text-sm" disabled={!sel.size || pendente} onClick={() => {
          if (!window.confirm(`Confirmar a chegada de ${sel.size} entrega(s)? As NF entram no Pré Recebimento.`)) return;
          iniciar(async () => {
            const r = await acaoRegistrarChegadas([...sel]);
            setMsg({ ok: r.feitas.map((f) => `NF ${f.numero} cadastrada no Pré Recebimento.`), erros: r.erros });
            setSel(new Set());
            router.refresh();
          });
        }}>{pendente ? "Registrando…" : `Confirmar chegada (${sel.size})`}</button>
        {msg?.ok.map((m) => <span key={m} className="text-xs text-emerald-700">✔ {m}</span>)}
        {msg?.erros.map((m) => <span key={m} className="text-xs text-red-700">{m}</span>)}
      </div>
    </section>
  );
}
