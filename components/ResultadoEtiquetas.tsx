import type { ResultadoEtiquetas as Resultado } from "@/lib/gs1";
import { comoResolver } from "@/lib/ajuda-etiquetas";

/** Resultado do verificador das etiquetas GS1: problemas (impedem o envio) e avisos (o Depósito confere). */
export function ResultadoEtiquetas({ r, compacto }: { r: Resultado; compacto?: boolean }) {
  const { ajudas, causaUnica } = comoResolver(r.erros, r.avisos);
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${r.ok ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"}`}>
      <p className={`font-semibold ${r.ok ? "text-emerald-800" : "text-red-800"}`}>
        {r.ok ? "✔ Etiquetas de acordo com o Manual de Embalagem (MAR 71000/522N)" : "✖ Etiquetas fora do padrão: corrija e envie de novo"}
      </p>
      <p className="text-xs text-slate-600">Verificação automática: {r.resumo}.</p>
      {r.arquivos && r.arquivos.length > 1 && (
        <p className="text-xs text-slate-600">Conferidos juntos {r.arquivos.length} arquivos: {r.arquivos.map((n, i) => `${i + 1}) ${n}`).join(" · ")}</p>
      )}
      {r.erros.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-red-800">{r.erros.map((e) => <li key={e}>{e}</li>)}</ul>
      )}
      {r.avisos.length > 0 && (
        <div className="mt-1.5">
          <p className="text-xs font-semibold text-amber-800">Avisos (não impedem o envio; o Depósito confere):</p>
          <ul className="list-disc space-y-0.5 pl-5 text-amber-900">{r.avisos.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {ajudas.length > 0 && (
        <details open={!r.ok} className="mt-2 rounded-lg border border-sky-200 bg-white px-3 py-2">
          <summary className="cursor-pointer font-semibold text-marinha">🛠️ Como resolver (passo a passo)</summary>
          {causaUnica && <p className="mt-1.5 rounded bg-sky-50 px-2 py-1 text-sky-900">💡 {causaUnica}</p>}
          <ol className="mt-1.5 space-y-2">
            {ajudas.map((a, i) => (
              <li key={a.chave}>
                <p className="font-semibold text-slate-900">{ajudas.length > 1 ? `${i + 1}. ` : ""}{a.titulo}</p>
                <ul className="list-disc space-y-0.5 pl-5 text-slate-700">{a.passos.map((p) => <li key={p}>{p}</li>)}</ul>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-slate-500">Depois de corrigir, gere o PDF de novo e anexe no lugar do anterior: a verificação é feita na hora. Se a dúvida continuar, escreva para o Depósito na conversa desta entrega.</p>
        </details>
      )}
      {r.cruzamento && r.cruzamento.length > 0 && (() => {
        const conferivel = (c: (typeof r.cruzamento)[number]) => c.pis.length > 0 || c.gtin;
        const faltam = r.cruzamento.filter((c) => !c.etiquetas && conferivel(c)).length;
        const semInfo = r.cruzamento.filter((c) => !c.etiquetas && !conferivel(c)).length;
        return (
          <details open={faltam > 0} className="mt-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-slate-700">
              Itens da NF × etiquetas de item: {r.cruzamento.length - faltam - semInfo} de {r.cruzamento.length} conferido(s){faltam ? ` · ${faltam} sem etiqueta` : ""}{semInfo ? ` · ${semInfo} sem PI/GTIN para conferir` : ""}
            </summary>
            <div className="mt-1 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-slate-500">
                  <tr><th className="pr-2">Item</th><th className="pr-2">Descrição na NF</th><th className="pr-2">PI</th><th>Etiqueta do item</th></tr>
                </thead>
                <tbody className="text-slate-700">
                  {r.cruzamento.map((c) => (
                    <tr key={c.n} className="border-t border-slate-200/70 align-top">
                      <td className="pr-2 tabular-nums">{c.n}</td>
                      <td className="pr-2">{c.descricao}</td>
                      <td className="pr-2 tabular-nums">{c.pis.length ? c.pis.join(", ") : "—"}{c.origem === "catalogo" && <span className="text-slate-400" title="PI pela correlação com o catálogo do estoque (não está escrito na NF)"> (catálogo)</span>}</td>
                      <td className={c.etiquetas ? "text-emerald-700" : conferivel(c) ? "text-red-700" : "text-slate-400"}>
                        {c.etiquetas ? `✔ ${c.etiquetas} etiqueta(s) — pelo ${c.por === "pi" ? "NSN" : "GTIN"}` : c.pis.length ? "✖ nenhuma etiqueta com este PI" : c.gtin ? "✖ nenhuma etiqueta com este GTIN" : "não conferido (sem PI na NF nem no catálogo, e sem GTIN)"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">O PI do item é o final do NSN (campo 7001) da etiqueta: NSN 8405-<strong>19-123-4567</strong> → PI 191234567.</p>
          </details>
        );
      })()}
      {!compacto && r.etiquetas.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-xs font-semibold text-slate-600">Dados lidos nos códigos ({r.etiquetas.length})</summary>
          <div className="mt-1 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500">
                <tr><th className="pr-2">Pág.</th><th className="pr-2">Etiqueta</th><th className="pr-2">GTIN</th><th className="pr-2">NSN</th><th className="pr-2">Lote</th><th className="pr-2">Fabricação</th><th className="pr-2">OC</th><th className="pr-2">Qtd</th><th>SSCC</th></tr>
              </thead>
              <tbody className="tabular-nums text-slate-700">
                {r.etiquetas.map((e, i) => (
                  <tr key={i} className="border-t border-slate-200/70">
                    <td className="pr-2">{e.arquivo ? `${e.arquivo}/` : ""}{e.pagina}</td><td className="pr-2">{e.tipo === "material" ? "Item" : "Caixa"}</td>
                    <td className="pr-2">{e.gtin?.replace(/^0(?=\d{13}$)/, "") ?? "—"}</td>
                    <td className="pr-2">{e.nsn ? `${e.nsn.slice(0, 4)}-${e.nsn.slice(4, 6)}-${e.nsn.slice(6, 9)}-${e.nsn.slice(9)}` : "—"}</td>
                    <td className="pr-2">{e.lote ?? "—"}</td><td className="pr-2">{e.fab ? e.fab.split("-").reverse().join("/") : "—"}</td>
                    <td className="pr-2">{e.oc ?? "—"}</td><td className="pr-2">{e.qtd ?? ""}</td><td>{e.sscc ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
