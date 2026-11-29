"use client";

import { useState, type ReactNode } from "react";

/** Tabelas de itens recolhidas: um botão mostra os itens da NF, outro os itens × estoque (PI); um troca pelo outro. */
export function AlternarItens({ nf, estoque, qtd }: { nf: ReactNode; estoque: ReactNode; qtd: number }) {
  const [ver, setVer] = useState<"" | "nf" | "estoque">("");
  const botao = (k: "nf" | "estoque", rotulo: string) => (
    <button type="button" onClick={() => setVer(ver === k ? "" : k)} aria-pressed={ver === k}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium ring-1 ring-inset ${ver === k ? "bg-marinha text-white ring-marinha" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}>
      {ver === k ? `Ocultar ${rotulo.toLowerCase()}` : rotulo}
    </button>
  );
  return (
    <div className="space-y-3">
      <div className="cartao flex flex-wrap items-center justify-between gap-3 px-5 py-3">
        <h2 className="text-[15px] font-semibold text-slate-900">Itens <span className="font-normal text-slate-400">({qtd})</span></h2>
        <div className="flex flex-wrap gap-2">
          {botao("nf", "Itens da NF")}
          {estoque ? botao("estoque", "Itens × estoque (PI)") : null}
        </div>
      </div>
      {ver === "nf" && nf}
      {ver === "estoque" && estoque}
    </div>
  );
}
