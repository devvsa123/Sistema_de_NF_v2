import Link from "next/link";
import { complementosDe, faltasDaNota, mesmaNF } from "@/lib/complemento";
import { podeCadastrar, type Usuario } from "@/lib/auth";
import { dataHora, moeda, numero, situacao } from "@/lib/format";
import { FormAcao } from "./FormAcao";
import { acaoEntregaFalta, acaoItensDoComplemento, acaoVincularComplemento } from "@/app/acoes/complemento";

/**
 * Página da NF: a falta (NF Parcial) e a entrega dela. Quem cadastra NF registra a entrega da falta a partir daqui
 * (novo trâmite vinculado, só com o que faltava), em vez de cadastrar a mesma NF de novo.
 */
export async function EntregaFalta({ nota, u }: { nota: { id: number; numero: string; parcial: boolean; complemento_de: number | null; status: string; itens?: unknown[] | null }; u: Usuario }) {
  if (nota.complemento_de) return <ItensDoComplemento nota={nota} u={u} />;
  const [faltas, complementos, outros] = await Promise.all([
    nota.parcial ? faltasDaNota(nota.id) : Promise.resolve([]), complementosDe(nota.id), u.papel === "admin" ? mesmaNF(nota.id) : Promise.resolve([]),
  ]);
  const duplicadas = outros.filter((o) => o.id !== nota.complemento_de && o.complemento_de !== nota.id);
  const podeVincular = u.papel === "admin" && !nota.complemento_de && duplicadas.length > 0;
  if (!nota.parcial && !complementos.length && !podeVincular) return null;
  const aberto = complementos.some((c) => ["em_tramite", "reprovada", "aguardando_entrega"].includes(c.status));
  return (
    <section className="cartao border-l-4 border-l-orange-500 p-5" id="falta">
      <h2 className="text-[15px] font-semibold text-slate-900">Falta e entrega da falta</h2>
      {nota.parcial && (
        <>
          <p className="mt-0.5 text-xs text-slate-500">Esta NF foi recebida a menor. Quando o fornecedor entregar o que faltou, registre a entrega da falta aqui: ela vira um novo trâmite vinculado a esta NF, só com as quantidades que faltavam (sem cadastrar a NF de novo).</p>
          {faltas.length > 0 ? (
            <ul className="mt-2 space-y-0.5 text-sm">
              {faltas.map((f) => <li key={f.n}>• Item {f.n} — {f.descricao}: <strong>{numero(f.falta, Number.isInteger(f.falta) ? 0 : 2)} {f.un}</strong> a menor{f.vUnit ? <span className="text-slate-500"> ({moeda(f.falta * f.vUnit)})</span> : null}</li>)}
            </ul>
          ) : <p className="mt-2 text-sm text-slate-600">O último Check-list não traz as quantidades a menor por item; a entrega da falta levará os itens da NF inteira.</p>}
        </>
      )}
      {complementos.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {complementos.map((c) => (
            <li key={c.id}>📦 <Link href={`/notas/${c.id}`} className="font-semibold text-marinha hover:underline">Entrega da falta (registro nº {c.id})</Link>
              <span className="text-slate-500"> · {situacao({ status: c.status, etapa_nome: c.etapa })} · recebida em {dataHora(c.recebida_em)} · {moeda(c.valor)}</span></li>
          ))}
        </ul>
      )}
      {nota.parcial && podeCadastrar(u) && !aberto && (
        <FormAcao acao={acaoEntregaFalta} botao="Registrar entrega da falta" classeBotao="botao h-9 text-sm" className="mt-3 flex flex-wrap items-end gap-2"
          confirmar={`Registrar a entrega da falta da NF ${nota.numero}? Um novo trâmite começa no Pré Recebimento, só com as quantidades que faltavam.`}>
          <input type="hidden" name="id" value={nota.id} />
          <label className="block min-w-64 flex-1"><span className="rotulo">Observação (opcional)</span><input name="obs" maxLength={500} className="campo" placeholder="ex.: falta entregue em 2 volumes" /></label>
        </FormAcao>
      )}
      {podeVincular && (
        <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm ring-1 ring-amber-200">
          <p className="text-amber-900"><strong>Esta NF tem outro registro com o mesmo número e empresa</strong> (cadastrada de novo). Se este registro for a entrega da falta, vincule-o à NF original:</p>
          {duplicadas.map((o) => (
            <FormAcao key={o.id} acao={acaoVincularComplemento} botao={`Marcar este registro como entrega da falta do registro nº ${o.id}`} classeBotao="botao-sec h-8 px-3 text-xs" className="mt-2 flex flex-wrap items-center gap-2"
              confirmar="Marcar este registro como a entrega da falta da NF original?">
              <input type="hidden" name="id" value={nota.id} /><input type="hidden" name="original" value={o.id} />
              <span className="text-xs text-slate-600">Registro nº {o.id}: {situacao({ status: o.status, etapa_nome: o.etapa })}, recebida em {dataHora(o.recebida_em)}{o.parcial ? " · Parcial" : ""}</span>
            </FormAcao>
          ))}
        </div>
      )}
    </section>
  );
}

/** Página da entrega da falta: traz da NF original os itens (as quantidades que faltaram ou, sem elas, todos os itens). */
async function ItensDoComplemento({ nota, u }: { nota: { id: number; numero: string; complemento_de: number | null; status: string; itens?: unknown[] | null }; u: Usuario }) {
  if (u.papel !== "admin" && !podeCadastrar(u)) return null;
  if (!["em_tramite", "reprovada", "aguardando_entrega"].includes(nota.status)) return null;
  const faltas = await faltasDaNota(nota.complemento_de!);
  const temItens = (nota.itens?.length ?? 0) > 0;
  return (
    <section className={`cartao border-l-4 p-5 ${temItens ? "border-l-slate-300" : "border-l-orange-500"}`} id="falta">
      <h2 className="text-[15px] font-semibold text-slate-900">Itens da entrega da falta</h2>
      <p className="mt-0.5 text-sm text-slate-600">
        {temItens ? `Este registro tem ${nota.itens!.length} item(ns). ` : "Este registro ainda não tem os itens da NF. "}
        {faltas.length
          ? `Pelo Check-list da NF original faltaram ${faltas.length} item(ns): ${faltas.map((f) => `item ${f.n} (${numero(f.falta, Number.isInteger(f.falta) ? 0 : 2)} ${f.un})`).join(", ")}.`
          : "A NF original não tem a falta registrada no Check-list: serão trazidos todos os itens dela, para o TAV e o Check-list registrarem o que de fato chegou."}
      </p>
      <FormAcao acao={acaoItensDoComplemento} botao={temItens ? "Trazer de novo os itens da NF original" : "Trazer os itens da NF original"} classeBotao={temItens ? "botao-sec h-9 px-3 text-sm" : "botao h-9 text-sm"} className="mt-3"
        confirmar={temItens ? "Substituir os itens deste registro pelos da NF original? O TAV e o Check-list já emitidos não mudam." : "Trazer os itens da NF original para este registro?"}>
        <input type="hidden" name="id" value={nota.id} />
      </FormAcao>
    </section>
  );
}
