"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoCancelarPrioridade, acaoCriarPrioridade } from "@/app/acoes/prioridades";
import type { OpcoesPrioridade } from "@/lib/prioridades";

/** Formulário do administrador: marcar o que falta na NF (documento ou assinatura) e o setor que resolve. */
export function NovaPrioridade({ notaId, op }: { notaId: number; op: OpcoesPrioridade }) {
  const [tipo, setTipo] = useState<"documento" | "assinatura">(op.assinaturas.length && !op.documentos.some((d) => d.falta) ? "assinatura" : "documento");
  const doc0 = op.documentos[0];
  const ass0 = op.assinaturas[0];
  const [tipoDoc, setTipoDoc] = useState(doc0?.tipoId ?? 0);
  const [chave, setChave] = useState(ass0?.chave ?? "");
  const padrao = (id: number | null | undefined) => id ?? op.etapaAtual ?? op.etapas[0]?.id ?? 0;
  const [etapa, setEtapa] = useState(padrao(tipo === "documento" ? doc0?.etapaId : ass0?.etapaId));
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();

  function mudarTipo(t: "documento" | "assinatura") {
    setTipo(t);
    setEtapa(padrao(t === "documento" ? op.documentos.find((d) => d.tipoId === tipoDoc)?.etapaId : op.assinaturas.find((a) => a.chave === chave)?.etapaId));
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(""); setOk("");
    iniciar(async () => {
      const r = await acaoCriarPrioridade({ notaId, tipo, etapaId: etapa, tipoDocumentoId: tipoDoc, chave, observacao: obs });
      if (r.erro) { setErro(r.erro); return; }
      setObs(""); setOk("Prioridade marcada: o pedido já aparece no topo da fila do setor.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={enviar} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-1.5"><input type="radio" name="tipo-prio" checked={tipo === "documento"} onChange={() => mudarTipo("documento")} /> Falta documento</label>
        <label className={`flex items-center gap-1.5 ${op.assinaturas.length ? "" : "text-slate-400"}`}><input type="radio" name="tipo-prio" disabled={!op.assinaturas.length} checked={tipo === "assinatura"} onChange={() => mudarTipo("assinatura")} /> Falta assinatura</label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {tipo === "documento" ? (
          <label className="block"><span className="rotulo">Documento que falta</span>
            <select className="campo" value={tipoDoc} onChange={(e) => { const v = Number(e.target.value); setTipoDoc(v); setEtapa(padrao(op.documentos.find((d) => d.tipoId === v)?.etapaId)); }}>
              {op.documentos.map((d) => <option key={d.tipoId} value={d.tipoId}>{d.nome}{d.falta ? " — falta" : ""}</option>)}
            </select>
          </label>
        ) : (
          <label className="block"><span className="rotulo">Assinatura que falta</span>
            <select className="campo" value={chave} onChange={(e) => { const v = e.target.value; setChave(v); setEtapa(padrao(op.assinaturas.find((a) => a.chave === v)?.etapaId)); }}>
              {op.assinaturas.map((a) => <option key={a.chave} value={a.chave}>{a.rotulo}</option>)}
            </select>
          </label>
        )}
        <label className="block"><span className="rotulo">Quem resolve (setor)</span>
          <select className="campo" value={etapa} onChange={(e) => setEtapa(Number(e.target.value))}>
            {op.etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}{e.id === op.etapaAtual ? " (etapa atual da NF)" : ""}</option>)}
          </select>
        </label>
      </div>
      <label className="block"><span className="rotulo">Observação para o setor (opcional)</span>
        <input className="campo" maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: urgente, pagamento no fim do mês" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="botao h-9 text-sm" disabled={pendente}>{pendente ? "Marcando…" : "Marcar prioridade"}</button>
        {ok && <span className="text-xs text-emerald-700">{ok}</span>}
        {erro && <span role="alert" className="text-xs text-red-700">{erro}</span>}
      </div>
    </form>
  );
}

export function CancelarPrioridade({ id }: { id: number }) {
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  return (
    <button type="button" disabled={pendente} className="text-xs font-medium text-red-700 hover:underline"
      onClick={() => { if (window.confirm("Cancelar este pedido prioritário?")) iniciar(async () => { const r = await acaoCancelarPrioridade(id); if (r.erro) window.alert(r.erro); router.refresh(); }); }}>
      {pendente ? "Cancelando…" : "Cancelar"}
    </button>
  );
}
