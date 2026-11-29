"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { FormAcao } from "./FormAcao";
import { acaoAjusteAdmin } from "@/app/acoes/notas";

/**
 * Ajuste do administrador direto no caminho da tramitação: clica na etapa (ou na situação) para onde a NF deve ir,
 * escreve a justificativa e aplica. Fica registrado no histórico.
 */
type Destino = { valor: string; nome: string };
const Ctx = createContext<{ destino: Destino | null; escolher: (d: Destino | null) => void } | null>(null);

export function AjusteCaminho({ children }: { children: ReactNode }) {
  const [destino, escolher] = useState<Destino | null>(null);
  return <Ctx.Provider value={{ destino, escolher }}>{children}</Ctx.Provider>;
}

/** Envolve um passo do caminho: para o administrador, vira um botão que escolhe o destino do ajuste. */
export function PassoAjuste({ valor, nome, atual, children }: { valor: string; nome: string; atual?: boolean; children: ReactNode }) {
  const c = useContext(Ctx);
  if (!c || atual) return <>{children}</>;
  const marcado = c.destino?.valor === valor;
  return (
    <button type="button" onClick={() => c.escolher(marcado ? null : { valor, nome })} title={`Mover a NF para ${nome} (ajuste do administrador)`}
      className={`rounded-lg px-1 pb-1 transition hover:bg-amber-50 ${marcado ? "bg-amber-100 ring-2 ring-amber-400" : ""}`}>
      {children}
    </button>
  );
}

/** Outras situações (sem passo no caminho) e o formulário da justificativa. */
export function FormAjusteCaminho({ notaId, extras }: { notaId: number; extras: Destino[] }) {
  const c = useContext(Ctx);
  if (!c) return null;
  const { destino, escolher } = c;
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>Administrador: clique na etapa para onde a NF deve ir{extras.length ? " ou marque" : ""}</span>
        {extras.map((x) => (
          <button key={x.valor} type="button" onClick={() => escolher(destino?.valor === x.valor ? null : x)}
            className={`rounded-full px-2 py-0.5 font-medium ring-1 ${destino?.valor === x.valor ? "bg-amber-100 text-amber-900 ring-amber-400" : "text-slate-600 ring-slate-300 hover:bg-slate-50"}`}>{x.nome}</button>
        ))}
      </p>
      {destino && (
        <FormAcao key={destino.valor} acao={acaoAjusteAdmin} botao={`Mover para ${destino.nome}`} classeBotao="botao-perigo h-9 text-sm"
          className="mt-2 flex flex-wrap items-end gap-2 rounded-lg bg-amber-50 p-3 ring-1 ring-amber-200" confirmar={`Mover a NF para ${destino.nome}?`}>
          <input type="hidden" name="id" value={notaId} />
          <input type="hidden" name="destino" value={destino.valor} />
          <label className="block min-w-64 flex-1"><span className="rotulo">Justificativa do ajuste (vai para o histórico) *</span>
            <input name="motivo" className="campo" required maxLength={500} autoFocus placeholder={`Por que mover para ${destino.nome}?`} />
          </label>
          <button type="button" className="botao-sec h-9 text-sm" onClick={() => escolher(null)}>Cancelar</button>
        </FormAcao>
      )}
    </div>
  );
}
