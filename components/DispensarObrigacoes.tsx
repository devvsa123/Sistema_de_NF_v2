"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoDesfazerObrigacao, acaoDispensarObrigacoes } from "@/app/acoes/pacote";

type Item = { texto: string; rotulo: string; detalhe: string };
type Dispensa = { id: number; texto: string; motivo: string; por: string; em: string };

/**
 * Administrador geral, no check-list da NF: retira a obrigatoriedade de documentos (de qualquer etapa) e de assinaturas
 * pendentes nesta NF, com motivo. A NF passa a poder avançar sem eles; a fila e o pacote final também deixam de cobrá-los.
 */
export function DispensarObrigacoes({ notaId, documentos, assinaturas, dispensas, podeDispensar, admin }: {
  notaId: number; documentos: Item[]; assinaturas: Item[]; dispensas: Dispensa[]; podeDispensar: boolean; admin: boolean;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [motivo, setMotivo] = useState("");
  const [aviso, setAviso] = useState<{ ok?: string; erro?: string }>({});
  const [pendente, iniciar] = useTransition();
  const marcar = (t: string, sim: boolean) => setMarcadas((m) => { const n = new Set(m); if (sim) n.add(t); else n.delete(t); return n; });

  const dispensar = () => iniciar(async () => {
    const r = await acaoDispensarObrigacoes(notaId, [...marcadas], motivo);
    setAviso(r);
    if (r.ok) { setMarcadas(new Set()); setMotivo(""); setAberto(false); router.refresh(); }
  });
  const desfazer = (d: Dispensa) => {
    if (!window.confirm(`Desfazer a dispensa? Volta a ser obrigatório nesta NF:\n\n${d.texto}`)) return;
    iniciar(async () => { const r = await acaoDesfazerObrigacao(notaId, d.id); setAviso(r); if (r.ok) router.refresh(); });
  };

  const grupo = (titulo: string, itens: Item[]) => itens.length > 0 && (
    <fieldset className="space-y-1">
      <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">{titulo}</legend>
      {itens.map((i) => (
        <label key={i.texto} className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 text-sm hover:bg-slate-50">
          <input type="checkbox" className="mt-1" checked={marcadas.has(i.texto)} onChange={(e) => marcar(i.texto, e.target.checked)} />
          <span>{i.rotulo} <span className="text-xs text-slate-500">· {i.detalhe}</span></span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <div className="mt-3 space-y-2">
      {dispensas.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Dispensado pelo administrador geral nesta NF</p>
          <ul className="mt-1 space-y-1">
            {dispensas.map((d) => (
              <li key={d.id} className="text-slate-700">
                ⊘ {d.texto} <span className="text-xs text-slate-500">— {d.por}, {d.em}. Motivo: {d.motivo}</span>
                {admin && <button type="button" className="ml-2 text-xs font-medium text-red-600 underline" disabled={pendente} onClick={() => desfazer(d)}>desfazer</button>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {podeDispensar && (documentos.length > 0 || assinaturas.length > 0) && (!aberto ? (
        <button type="button" className="text-xs font-semibold text-marinha hover:underline" onClick={() => { setAberto(true); setAviso({}); }}>
          Administrador geral: retirar a obrigatoriedade de documentos ou assinaturas desta NF
        </button>
      ) : (
        <div className="space-y-3 rounded-lg border border-amber-300 bg-white p-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">Retirar a obrigatoriedade nesta NF</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Marque o que deixa de ser exigido. A NF passa a poder seguir sem esses itens, a fila deixa de apontá-los e o pacote final
              não os cobra. Vale só para esta NF; a dispensa e o motivo vão para o histórico e podem ser desfeitos.
            </p>
          </div>
          {grupo("Documentos obrigatórios ainda não anexados", documentos)}
          {grupo("Assinaturas pendentes", assinaturas)}
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-64 flex-1"><span className="rotulo">Motivo *</span>
              <input className="campo" maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)}
                placeholder="ex.: laudo não exigido no Termo de Referência desta compra" /></label>
            <button type="button" className="botao-perigo h-10 text-sm" disabled={pendente || !marcadas.size || motivo.trim().length < 5} onClick={dispensar}>
              {pendente ? "Aguarde…" : `Retirar obrigatoriedade${marcadas.size > 1 ? ` (${marcadas.size})` : ""}`}
            </button>
            <button type="button" className="botao-sec h-10 text-sm" onClick={() => { setAberto(false); setMarcadas(new Set()); }}>Cancelar</button>
          </div>
        </div>
      ))}
      {aviso.erro && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{aviso.erro}</p>}
      {aviso.ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{aviso.ok}</p>}
    </div>
  );
}
