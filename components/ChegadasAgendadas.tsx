"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoNaoCompareceu, acaoRegistrarChegadas } from "@/app/acoes/agendamento";

export type Chegada = {
  id: number; codigo: string; notaId: number | null; empresa: string; cnpj: string; numero: string; serie: string; emissao: string; oc: string;
  valor: number | null; dia: string; horario: string; primeiraEntrega: boolean;
  caixas: { n: number; parcial: boolean; fonte: string } | null; volumesFornecedor: number | null; caixasEtiqueta: number | null;
  itens: { qtd: string; un: string; descricao: string }[]; resumoItens: string; etiquetas: boolean | null;
};

const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const SEMANA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const br = (d: string) => d.split("-").reverse().join("/");
const somarDias = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const totalCaixas = (ls: Chegada[]) => {
  const n = ls.reduce((s, c) => s + (c.caixas?.n ?? 0), 0);
  if (!n) return "?";
  return `${n.toLocaleString("pt-BR")}${ls.some((c) => !c.caixas || c.caixas.parcial) ? "+" : ""}`;
};

/**
 * Etapa "Agendadas" da Minha fila: as NF com entrega confirmada, separadas pelo dia em que chegam.
 * Quando o fornecedor chega, o Recebimento marca a NF e confirma o recebimento: ela entra no Pré Recebimento,
 * com a NF, o laudo e as etiquetas nos documentos.
 */
export function ChegadasAgendadas({ itens, hoje }: { itens: Chegada[]; hoje: string }) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<{ ok: { numero: string; notaId: number }[]; erros: string[] } | null>(null);
  const [pendente, iniciar] = useTransition();
  const router = useRouter();

  const atrasadas = itens.filter((c) => c.dia < hoje);
  const dias = [...new Set(itens.filter((c) => c.dia >= hoje).map((c) => c.dia))].sort();
  const grupos: { chave: string; titulo: string; ls: Chegada[]; cor: string }[] = [
    ...(atrasadas.length ? [{ chave: "atrasadas", titulo: "Data já passou — ainda não chegaram", ls: atrasadas, cor: "red" }] : []),
    ...dias.map((d) => ({
      chave: d, ls: itens.filter((c) => c.dia === d), cor: d === hoje ? "emerald" : "slate",
      titulo: `${d === hoje ? "Hoje · " : d === somarDias(hoje, 1) ? "Amanhã · " : ""}${SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()]}, ${br(d)}`,
    })),
  ];
  const alternar = (ids: number[], marcar: boolean) => setSel((s) => { const n = new Set(s); for (const id of ids) if (marcar) n.add(id); else n.delete(id); return n; });
  const selecionadas = itens.filter((c) => sel.has(c.id));
  const futuras = selecionadas.filter((c) => c.dia > hoje).length;

  const confirmar = () => {
    const aviso = futuras ? `\n\nAtenção: ${futuras} delas está(ão) agendada(s) para outro dia (chegada antecipada).` : "";
    if (!window.confirm(`Confirmar o recebimento de ${sel.size} NF? Elas entram no Pré Recebimento.${aviso}`)) return;
    iniciar(async () => {
      const r = await acaoRegistrarChegadas([...sel]);
      setMsg({ ok: r.feitas, erros: r.erros });
      setSel(new Set());
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      {msg && (msg.ok.length > 0 || msg.erros.length > 0) && (
        <section className="cartao space-y-1 px-4 py-3 text-sm" role="status">
          {msg.ok.map((f) => <p key={f.notaId} className="text-emerald-700">✔ NF {f.numero} recebida: está no Pré Recebimento. <Link href={`/notas/${f.notaId}`} className="font-semibold underline">Abrir NF</Link></p>)}
          {msg.erros.map((m) => <p key={m} className="text-red-700">{m}</p>)}
        </section>
      )}

      {/* atalhos por dia: a separação das NF por dia de entrega, de relance */}
      {grupos.length > 1 && (
        <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Dias de entrega">
          {grupos.map((g) => (
            <a key={g.chave} href={`#dia-${g.chave}`} className={`shrink-0 rounded-lg px-3 py-2 text-center ring-1 hover:brightness-95 ${g.cor === "red" ? "bg-red-50 ring-red-200" : g.cor === "emerald" ? "bg-emerald-50 ring-emerald-300" : "bg-white ring-slate-200"}`}>
              <span className={`block text-[11px] font-semibold uppercase ${g.cor === "red" ? "text-red-700" : "text-slate-500"}`}>
                {g.chave === "atrasadas" ? "Atrasadas" : g.chave === hoje ? `Hoje ${br(g.chave).slice(0, 5)}` : `${SEMANA[new Date(`${g.chave}T12:00:00Z`).getUTCDay()].slice(0, 3)} ${br(g.chave).slice(0, 5)}`}
              </span>
              <span className="block text-sm font-bold text-slate-900">{g.ls.length} NF</span>
              <span className="block text-[11px] text-slate-500">{totalCaixas(g.ls)} cx</span>
            </a>
          ))}
        </nav>
      )}

      {grupos.map((g) => {
        const ids = g.ls.map((c) => c.id);
        const todas = ids.every((id) => sel.has(id));
        const valor = g.ls.reduce((s, c) => s + (c.valor ?? 0), 0);
        return (
          <section key={g.chave} id={`dia-${g.chave}`} className={`cartao scroll-mt-4 overflow-hidden ${g.cor === "red" ? "ring-2 ring-red-200" : g.cor === "emerald" ? "ring-2 ring-emerald-300" : ""}`}>
            <header className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 ${g.cor === "red" ? "bg-red-50" : g.cor === "emerald" ? "bg-emerald-50" : "bg-slate-50"}`}>
              <label className="flex items-center gap-3">
                <input type="checkbox" checked={todas} onChange={() => alternar(ids, !todas)} aria-label={`Selecionar todas de ${g.titulo}`} />
                <h2 className="text-base font-semibold text-slate-900">{g.titulo}</h2>
              </label>
              <p className="text-sm text-slate-600">
                <strong className="text-slate-900">{g.ls.length}</strong> NF · <strong className="text-slate-900">{totalCaixas(g.ls)}</strong> caixa(s) · {moeda(valor)}
              </p>
            </header>
            <div className="overflow-x-auto">
              <table className="tabela min-w-[64rem] table-fixed text-sm">
                <colgroup><col className="w-10" /><col className="w-28" /><col /><col className="w-36" /><col className="w-24" /><col className="w-52" /><col className="w-32" /><col className="w-24" /><col className="w-28" /></colgroup>
                <thead><tr><th /><th>Horário</th><th>Fornecedor</th><th>NF</th><th>OC</th><th>Itens</th><th className="text-right">Valor</th><th className="text-right">Caixas</th><th>Etiquetas</th></tr></thead>
                <tbody>
                  {g.ls.map((c) => (
                    <tr key={c.id} className={`align-top ${sel.has(c.id) ? "bg-blue-50/60" : ""}`}>
                      <td><input type="checkbox" checked={sel.has(c.id)} onChange={() => alternar([c.id], !sel.has(c.id))} aria-label={`Selecionar NF ${c.numero}`} /></td>
                      <td className="whitespace-nowrap font-semibold tabular-nums">{c.horario}{g.chave === "atrasadas" && <span className="block text-xs font-normal text-red-700">{br(c.dia)}</span>}</td>
                      <td className="break-words">{c.empresa}<span className="block font-mono text-[11px] text-slate-400">{c.cnpj}</span></td>
                      <td>
                        <span className="font-semibold">{c.numero}</span>{c.serie && <span className="text-xs text-slate-500"> série {c.serie}</span>}
                        {c.emissao && <span className="block text-xs text-slate-500">emitida {br(c.emissao)}</span>}
                        <span className="mt-0.5 flex gap-2 text-xs">
                          <Link href={`/agendamentos/${c.id}`} className="font-mono text-marinha hover:underline" title="Agendamento">{c.codigo}</Link>
                          {c.notaId && <Link href={`/notas/${c.notaId}`} className="text-marinha hover:underline">ver NF</Link>}
                        </span>
                      </td>
                      <td>{c.oc || "—"}{c.primeiraEntrega && <span className="block text-[11px] font-semibold text-violet-700">1ª entrega da OC</span>}</td>
                      <td>
                        {c.itens.length ? (
                          <details>
                            <summary className="cursor-pointer text-slate-700">{c.resumoItens}</summary>
                            <ul className="mt-1 space-y-0.5 text-xs text-slate-600">{c.itens.map((i, k) => <li key={k}><span className="tabular-nums">{i.qtd} {i.un}</span> — {i.descricao}</li>)}</ul>
                          </details>
                        ) : <span className="text-slate-400">—</span>}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums">{c.valor !== null ? moeda(c.valor) : "—"}</td>
                      <td className="whitespace-nowrap text-right" title={c.caixas?.fonte}>
                        {c.caixas ? <span className="text-base font-bold tabular-nums">{c.caixas.n.toLocaleString("pt-BR")}{c.caixas.parcial && "+"}</span> : <span className="text-slate-400">?</span>}
                        {c.volumesFornecedor && c.caixas && c.volumesFornecedor !== c.caixas.n && <span className="block text-[11px] text-slate-500">fornecedor: {c.volumesFornecedor}</span>}
                        {!!c.caixasEtiqueta && c.caixas && c.caixasEtiqueta !== c.caixas.n && <span className="block text-[11px] text-slate-500">etiquetas: {c.caixasEtiqueta}</span>}
                      </td>
                      <td className="text-xs">
                        {c.etiquetas === true ? <span className="text-emerald-700">✔ conforme</span> : c.etiquetas === false ? <span className="text-red-700">✖ com problemas</span> : <span className="text-amber-700">não verificadas</span>}
                        <button type="button" className="mt-2 block font-medium text-red-700 hover:underline" disabled={pendente} onClick={() => {
                          if (!window.confirm(`Registrar que a entrega da NF ${c.numero} (${c.empresa}) não compareceu?`)) return;
                          iniciar(async () => { const r = await acaoNaoCompareceu(c.id); setMsg({ ok: [], erros: r.erro ? [r.erro] : [] }); router.refresh(); });
                        }}>Não compareceu</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
        <button type="button" className="botao" disabled={!sel.size || pendente} onClick={confirmar}>
          {pendente ? "Registrando…" : `Confirmar recebimento${sel.size ? ` (${sel.size})` : ""} → Pré Recebimento`}
        </button>
        <span className="text-xs text-slate-500">
          {sel.size ? `${sel.size} NF selecionada(s)${futuras ? ` · ${futuras} agendada(s) para outro dia` : ""}` : "Marque as NF que chegaram ao Depósito."}
        </span>
      </div>
    </div>
  );
}
