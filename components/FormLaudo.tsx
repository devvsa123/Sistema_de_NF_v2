"use client";

import { useState } from "react";
import { FormAcao } from "./FormAcao";
import { acaoEmitirLaudo } from "@/app/acoes/laudo";
import type { DadosLaudo } from "@/lib/laudo";

type ItemPericia = { n: number; descricao: string; qtd: number; un: string };
type Decisao = { res: "Aprovado" | "Reprovado"; obs: string };

/** Resultado por item: o perito aprova ou reprova cada item da NF, com a observação (obrigatória para o reprovado). */
function ResultadoPorItem({ itens, inicial }: { itens: ItemPericia[]; inicial?: DadosLaudo["itens"] }) {
  const [dec, setDec] = useState<Record<number, Decisao>>(() =>
    Object.fromEntries(itens.map((i) => {
      const x = inicial?.find((y) => y.n === i.n);
      return [i.n, { res: x?.resultado ?? "Aprovado", obs: x?.obs ?? "" }];
    })));
  const rep = itens.filter((i) => dec[i.n]?.res === "Reprovado").length;
  const todos = (res: Decisao["res"]) => setDec((d) => Object.fromEntries(itens.map((i) => [i.n, { ...d[i.n], res }])));
  const muda = (n: number, x: Partial<Decisao>) => setDec((d) => ({ ...d, [n]: { ...d[n], ...x } }));
  return (
    <section className="cartao space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-slate-900">Resultado por item</h2>
        <div className="flex gap-2 text-xs">
          <button type="button" onClick={() => todos("Aprovado")} className="botao-sec h-8 px-2 text-xs">Aprovar todos</button>
          <button type="button" onClick={() => todos("Reprovado")} className="botao-sec h-8 px-2 text-xs">Reprovar todos</button>
        </div>
      </div>
      <p className={`rounded-lg px-3 py-2 text-sm ${!rep ? "bg-emerald-50 text-emerald-900" : rep === itens.length ? "bg-red-50 text-red-900" : "bg-amber-50 text-amber-900"}`}>
        {!rep ? `Todos os ${itens.length} item(ns) aprovados.`
          : rep === itens.length ? `Todos os ${itens.length} item(ns) reprovados: a NF inteira será reprovada.`
          : <>Reprovação parcial: <b>{rep} de {itens.length}</b> item(ns) reprovado(s). Na reprovação, os itens aprovados seguem no trâmite como <b>NF parcial</b> e os reprovados ficam numa NF reprovada, aguardando a retirada.</>}
        {rep > 0 && " Marque também o resultado da perícia visual ou da laboratorial como Reprovado."}
      </p>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {itens.map((i) => {
          const d = dec[i.n];
          const reprovado = d?.res === "Reprovado";
          return (
            <li key={i.n} className={`grid gap-2 p-3 md:grid-cols-[minmax(0,1fr)_auto] ${reprovado ? "bg-red-50/60" : ""}`}>
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">Item {i.n} · {i.descricao}</p>
                <p className="text-xs text-slate-500">{i.qtd.toLocaleString("pt-BR")} {i.un}</p>
              </div>
              <div className="flex gap-1">
                {(["Aprovado", "Reprovado"] as const).map((r) => (
                  <label key={r} className="cursor-pointer">
                    <input type="radio" name={`item_res_${i.n}`} value={r} checked={d?.res === r} onChange={() => muda(i.n, { res: r })} className="peer sr-only" />
                    <span className={`inline-flex h-8 items-center rounded-lg border px-3 text-sm font-medium transition ${d?.res === r ? (r === "Reprovado" ? "border-red-600 bg-red-600 text-white" : "border-emerald-600 bg-emerald-600 text-white") : "border-slate-300 bg-white text-slate-700"}`}>{r}</span>
                  </label>
                ))}
              </div>
              <input name={`item_obs_${i.n}`} value={d?.obs ?? ""} onChange={(e) => muda(i.n, { obs: e.target.value })} maxLength={1000} required={reprovado}
                className="campo md:col-span-2" placeholder={reprovado ? "Justificativa da reprovação (obrigatória)" : "Observação (opcional)"} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const LIMITE = 3000; // caracteres por observação (o texto continua na página seguinte do laudo se precisar)

const VISUAL = ["Aprovado", "Aceitável", "Reprovado"];
const LAB = ["Aprovado", "Aceitável", "Reprovado", "Não se aplica"];

// campos controlados: depois de um erro de validação, o formulário não perde o que o perito já preencheu
function Opcoes({ nome, opcoes, valor, onChange }: { nome: string; opcoes: string[]; valor: string; onChange?: (v: string) => void }) {
  const [v, setV] = useState(valor);
  return (
    <div className="flex flex-wrap gap-2">
      {opcoes.map((o) => (
        <label key={o} className="cursor-pointer">
          <input type="radio" name={nome} value={o} checked={v === o} onChange={() => { setV(o); onChange?.(o); }} className="peer sr-only" required />
          <span className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition peer-checked:border-marinha peer-checked:bg-marinha peer-checked:text-white peer-focus-visible:ring-4 peer-focus-visible:ring-marinha/20">
            {o}
          </span>
        </label>
      ))}
    </div>
  );
}

function Contador({ nome, rotulo, inicial }: { nome: string; rotulo: string; inicial: string }) {
  const [t, setT] = useState(inicial);
  const n = t.length;
  return (
    <label className="block">
      <span className="rotulo flex justify-between">{rotulo}<span className={n > LIMITE ? "text-red-600" : "text-slate-400"}>{n}/{LIMITE}</span></span>
      <textarea name={nome} value={t} maxLength={LIMITE} rows={6} className="campo" onChange={(e) => setT(e.target.value)} />
    </label>
  );
}

function Entrada({ inicial = "", ...p }: React.InputHTMLAttributes<HTMLInputElement> & { inicial?: string }) {
  const [v, setV] = useState(inicial);
  return <input {...p} value={v} onChange={(e) => setV(e.target.value)} />;
}

export function FormLaudo({ id, inicial, itens = [] }: { id: number; inicial: Partial<DadosLaudo>; itens?: ItemPericia[] }) {
  const [medidas, setMedidas] = useState(inicial.medidas ?? "Sim");
  const [lab, setLab] = useState(inicial.resultado_laboratorial ?? "");
  const semLab = lab === "Não se aplica";
  return (
    <FormAcao acao={acaoEmitirLaudo} botao="Emitir Parecer da Divisão Técnica" className="space-y-5" manterCampos>
      <input type="hidden" name="id" value={id} />
      {itens.length > 0 && <ResultadoPorItem itens={itens} inicial={inicial.itens} />}

      <section className="cartao space-y-4 p-5">
        <h2 className="text-[15px] font-semibold text-slate-900">Perícia visual</h2>
        <div><span className="rotulo">Resultado *</span><Opcoes nome="resultado_visual" opcoes={VISUAL} valor={inicial.resultado_visual ?? ""} /></div>
        <div>
          <span className="rotulo">Foram aferidas todas as medidas comuns e básicas, de acordo com a especificação? *</span>
          <Opcoes nome="medidas" opcoes={["Sim", "Não"]} valor={medidas} onChange={setMedidas} />
        </div>
        {medidas === "Não" && (
          <label className="block"><span className="rotulo">Explicação (obrigatória quando “Não”)</span>
            <Entrada name="medidas_explicacao" inicial={inicial.medidas_explicacao} className="campo" maxLength={200} required /></label>
        )}
        <Contador nome="obs_visual" rotulo="Observações da perícia visual" inicial={inicial.obs_visual ?? ""} />
      </section>

      <section className="cartao space-y-4 p-5">
        <h2 className="text-[15px] font-semibold text-slate-900">Perícia laboratorial</h2>
        <div><span className="rotulo">Resultado *</span><Opcoes nome="resultado_laboratorial" opcoes={LAB} valor={lab} onChange={setLab} /></div>
        {!semLab && (
          <div className="grid gap-4 sm:grid-cols-3">
            <label><span className="rotulo">Número do ofício ao SENAI</span><Entrada name="numero_oficio" inicial={inicial.numero_oficio} className="campo" maxLength={60} /></label>
            <label><span className="rotulo">Enviado ao laboratório em</span><Entrada type="date" name="data_envio" inicial={inicial.data_envio} className="campo" /></label>
            <label><span className="rotulo">Recebido do laboratório em</span><Entrada type="date" name="data_recebimento" inicial={inicial.data_recebimento} className="campo" /></label>
          </div>
        )}
        {semLab && <p className="text-sm text-slate-500">Ofício e datas do laboratório sairão como “Não se aplica”.</p>}
        <Contador nome="obs_laboratorial" rotulo="Observações da perícia laboratorial" inicial={inicial.obs_laboratorial ?? ""} />
      </section>
      <p className="text-xs text-slate-500">Campos em branco saem como “Não se aplica” (ofício e datas) ou vazios. O laudo fica registrado no histórico da NF e pode ser baixado de novo depois.</p>
    </FormAcao>
  );
}
