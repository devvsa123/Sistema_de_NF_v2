"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoAnalisarAgendamento, acaoNaoCompareceu, acaoRegistrarChegadas } from "@/app/acoes/agendamento";

type Opcao = { valor: string; rotulo: string };

/** Conferência prévia do Depósito: NF, laudo e etiquetas; confirma a data, pede ajustes ou recusa. */
export function AnaliseAgendamento({ id, inicial, janelas, atual, semLaudo = false, cargas = {}, volumesEsta = "" }: {
  semLaudo?: boolean; id: number; inicial: { nf_ok: boolean | null; laudo_ok: boolean | null; etiquetas_ok: boolean | null }; janelas: Opcao[]; atual: string;
  cargas?: Record<string, { dia: string; janela: string; comEsta: string }>; volumesEsta?: string;
}) {
  const [marcas, setMarcas] = useState({ nf_ok: !!inicial.nf_ok, laudo_ok: !!inicial.laudo_ok, etiquetas_ok: !!inicial.etiquetas_ok });
  const [motivo, setMotivo] = useState("");
  const [janela, setJanela] = useState(atual);
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  const tudo = marcas.nf_ok && marcas.laudo_ok && marcas.etiquetas_ok;

  function decidir(decisao: "confirmar" | "ajustes" | "recusar") {
    setErro("");
    if (decisao === "recusar" && !window.confirm("Recusar este agendamento? O fornecedor terá de fazer um novo.")) return;
    iniciar(async () => {
      const r = await acaoAnalisarAgendamento({ id, decisao, ...marcas, motivo, janela });
      if (r.erro) { setErro(r.erro); return; }
      setMotivo("");
      router.refresh();
    });
  }

  const caixa = (k: keyof typeof marcas, rotulo: string, dica: string) => (
    <label className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${marcas[k] ? "border-emerald-300 bg-emerald-50" : "border-slate-200 bg-white"}`}>
      <input type="checkbox" className="mt-1" checked={marcas[k]} onChange={(e) => setMarcas((m) => ({ ...m, [k]: e.target.checked }))} />
      <span><strong className="text-slate-800">{rotulo}</strong><span className="block text-xs text-slate-500">{dica}</span></span>
    </label>
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-2 md:grid-cols-3">
        {caixa("nf_ok", "NF conferida", "dados, OC e itens de acordo com a OC")}
        {semLaudo ? caixa("laudo_ok", "Dispensa do laudo conferida", "o fornecedor declarou que o Termo de Referência não exige laudo para estes itens")
          : caixa("laudo_ok", "Laudo conforme", "laudo laboratorial correto e emitido dentro do prazo")}
        {caixa("etiquetas_ok", "Etiquetas GS1 conformes", "PI, QR Code, GTIN, descrição, quantidade e tamanho (MAR 71000/522N)")}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block"><span className="rotulo">Data e horário da entrega</span>
          <select className="campo" value={janela} onChange={(e) => setJanela(e.target.value)}>
            {janelas.map((j) => <option key={j.valor} value={j.valor}>{j.rotulo}</option>)}
          </select>
        </label>
        {cargas[janela] && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-sm text-slate-700 md:col-span-2 md:order-last">
            <p className="font-semibold text-emerald-900">📦 Volumes já confirmados para {janelas.find((j) => j.valor === janela)?.rotulo.split(" · ")[0]}</p>
            <p>No dia: <strong>{cargas[janela].dia}</strong> · neste horário: <strong>{cargas[janela].janela}</strong></p>
            <p>Esta NF: <strong>{volumesEsta}</strong> → o dia fica com <strong>{cargas[janela].comEsta}</strong> se você confirmar.</p>
          </div>
        )}
        <label className="block"><span className="rotulo">Mensagem ao fornecedor (obrigatória para pedir ajustes ou recusar)</span>
          <input className="campo" maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: etiqueta sem GTIN; laudo vencido; OC sem aceite" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="botao h-9 text-sm" disabled={pendente || !tudo} title={tudo ? "" : "Marque a NF, o laudo e as etiquetas como conferidos"} onClick={() => decidir("confirmar")}>✔ Confirmar entrega</button>
        <button type="button" className="botao-sec h-9 text-sm" disabled={pendente} onClick={() => decidir("ajustes")}>Pedir ajustes ao fornecedor</button>
        <button type="button" className="botao-perigo h-9 text-sm" disabled={pendente} onClick={() => decidir("recusar")}>Recusar</button>
        {pendente && <span className="text-xs text-slate-500">Salvando…</span>}
      </div>
      {erro && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}
    </div>
  );
}

/** No dia da entrega: o Pré-Recebimento confirma a chegada (a NF entra no trâmite) ou registra que não veio. */
export function ChegadaAgendamento({ id, numero }: { id: number; numero: string }) {
  const [erro, setErro] = useState("");
  const [pendente, iniciar] = useTransition();
  const router = useRouter();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="botao h-9 text-sm" disabled={pendente} onClick={() => {
          if (!window.confirm(`Confirmar a chegada da NF ${numero}? A NF será cadastrada no Pré Recebimento, com a NF, o laudo e as etiquetas nos documentos.`)) return;
          iniciar(async () => {
            const r = await acaoRegistrarChegadas([id]);
            if (r.feitas.length) { router.push(`/notas/${r.feitas[0].notaId}`); return; }
            setErro(r.erros.join(" "));
          });
        }}>{pendente ? "Registrando…" : "Confirmar chegada (Pré-Recebimento)"}</button>
        <button type="button" className="botao-sec h-9 text-sm" disabled={pendente} onClick={() => {
          if (!window.confirm("Registrar que o fornecedor não compareceu?")) return;
          iniciar(async () => { const r = await acaoNaoCompareceu(id); if (r.erro) setErro(r.erro); else router.refresh(); });
        }}>Não compareceu</button>
      </div>
      {erro && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}
    </div>
  );
}
