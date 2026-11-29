"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoCancelarPrioridade, acaoCriarPrioridades } from "@/app/acoes/prioridades";
import type { OpcoesPrioridade } from "@/lib/prioridades";

type Linha = { chave: string; tipo: "documento" | "assinatura"; rotulo: string; tipoDocumentoId?: number; chaveAss?: string; etapaPadrao: number; aberta: boolean; destaque: boolean };

/**
 * Formulário do administrador: marca de uma vez tudo o que falta na NF (documentos e assinaturas), cada item com o
 * setor que resolve. Enquanto houver pedido aberto, só o administrador tramita a NF.
 */
export function NovaPrioridade({ notaId, op }: { notaId: number; op: OpcoesPrioridade }) {
  const padrao = (id: number | null | undefined) => id ?? op.etapaAtual ?? op.etapas[0]?.id ?? 0;
  const linhas: Linha[] = [
    ...op.assinaturas.map((a) => ({ chave: `a:${a.chave}`, tipo: "assinatura" as const, rotulo: a.rotulo, chaveAss: a.chave, etapaPadrao: padrao(a.etapaId), aberta: a.aberta, destaque: !a.semCampo })),
    ...op.documentos.filter((d) => d.falta).map((d) => ({ chave: `d:${d.tipoId}`, tipo: "documento" as const, rotulo: `Anexar ${d.nome}`, tipoDocumentoId: d.tipoId, etapaPadrao: padrao(d.etapaId), aberta: d.aberta, destaque: true })),
  ];
  const outros = op.documentos.filter((d) => !d.falta);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [setor, setSetor] = useState<Record<string, number>>({});
  const [outroDoc, setOutroDoc] = useState(outros[0]?.tipoId ?? 0);
  const [outroSetor, setOutroSetor] = useState(padrao(outros[0]?.etapaId));
  const [extras, setExtras] = useState<{ tipoDocumentoId: number; nome: string; etapaId: number }[]>([]);
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  const nomeEtapa = (id: number) => op.etapas.find((e) => e.id === id)?.nome ?? "—";

  function alternar(k: string) {
    setMarcados((m) => { const n = new Set(m); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  }
  const total = marcados.size + extras.length;

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(""); setOk("");
    const itens = [
      ...linhas.filter((l) => marcados.has(l.chave)).map((l) => ({ tipo: l.tipo, etapaId: setor[l.chave] ?? l.etapaPadrao, tipoDocumentoId: l.tipoDocumentoId, chave: l.chaveAss })),
      ...extras.map((x) => ({ tipo: "documento" as const, etapaId: x.etapaId, tipoDocumentoId: x.tipoDocumentoId })),
    ];
    iniciar(async () => {
      const r = await acaoCriarPrioridades(notaId, itens, obs);
      if (r.erro) { setErro(r.erro); return; }
      setMarcados(new Set()); setExtras([]); setObs("");
      setOk(`${r.criados} pendência(s) marcada(s): cada uma já aparece no topo da fila do setor. Enquanto houver pendência, só você tramita esta NF.`);
      router.refresh();
    });
  }

  const selSetor = (valor: number, mudar: (v: number) => void) => (
    <select className="campo h-8 w-auto py-0 text-xs" value={valor} onChange={(e) => mudar(Number(e.target.value))}>
      {op.etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}{e.id === op.etapaAtual ? " (etapa atual)" : ""}</option>)}
    </select>
  );

  return (
    <form onSubmit={enviar} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-xs font-semibold text-slate-700">Marque tudo o que falta e, em cada item, o setor que resolve:</p>
      {linhas.length === 0 ? <p className="text-xs text-slate-500">Nenhuma assinatura ou documento pendente encontrado. Use “Outro documento” abaixo, se precisar.</p> : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {linhas.map((l) => (
            <li key={l.chave} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-sm ${l.aberta ? "opacity-60" : ""}`}>
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <input type="checkbox" disabled={l.aberta} checked={marcados.has(l.chave)} onChange={() => alternar(l.chave)} />
                <span className={l.destaque ? "text-slate-800" : "text-slate-500"}>{l.tipo === "documento" ? "📄" : "✍"} {l.rotulo}</span>
                {l.aberta && <span className="rounded bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">já marcada</span>}
              </label>
              {marcados.has(l.chave) && selSetor(setor[l.chave] ?? l.etapaPadrao, (v) => setSetor((s) => ({ ...s, [l.chave]: v })))}
            </li>
          ))}
        </ul>
      )}
      {outros.length > 0 && (
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="block"><span className="rotulo">Outro documento</span>
            <select className="campo h-8 w-auto py-0 text-xs" value={outroDoc} onChange={(e) => { const v = Number(e.target.value); setOutroDoc(v); setOutroSetor(padrao(outros.find((d) => d.tipoId === v)?.etapaId)); }}>
              {outros.map((d) => <option key={d.tipoId} value={d.tipoId}>{d.nome}</option>)}
            </select>
          </label>
          <label className="block"><span className="rotulo">Setor</span>{selSetor(outroSetor, setOutroSetor)}</label>
          <button type="button" className="botao-sec h-8 px-3 text-xs" onClick={() => {
            const d = outros.find((x) => x.tipoId === outroDoc);
            if (d && !extras.some((x) => x.tipoDocumentoId === d.tipoId && x.etapaId === outroSetor)) setExtras((x) => [...x, { tipoDocumentoId: d.tipoId, nome: d.nome, etapaId: outroSetor }]);
          }}>+ Incluir</button>
        </div>
      )}
      {extras.length > 0 && (
        <ul className="space-y-1 text-sm">
          {extras.map((x, i) => (
            <li key={`${x.tipoDocumentoId}-${x.etapaId}`} className="flex items-center gap-2">📄 Anexar {x.nome} <span className="text-slate-500">· {nomeEtapa(x.etapaId)}</span>
              <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => setExtras((e) => e.filter((_, j) => j !== i))}>tirar</button>
            </li>
          ))}
        </ul>
      )}
      <label className="block"><span className="rotulo">Observação para os setores (opcional)</span>
        <input className="campo" maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: urgente, pagamento no fim do mês" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="botao h-9 text-sm" disabled={pendente || !total}>{pendente ? "Marcando…" : `Marcar ${total || ""} pendência(s)`}</button>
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
