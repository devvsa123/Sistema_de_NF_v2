import Link from "next/link";
import { opcoesPrioridade, prioridadesDaNota, type Prioridade } from "@/lib/prioridades";
import { dataHora } from "@/lib/format";
import { BotaoDocumentos } from "./DocumentosProcesso";
import { CancelarPrioridade, NovaPrioridade } from "./PrioridadesAdmin";

const SITUACAO: Record<string, string> = { feito: "✔ atendido", cancelado: "cancelado", encerrada: "NF saiu do trâmite" };

/** Página da NF: os pedidos prioritários (todos veem os abertos; o administrador marca e cancela). */
export async function PrioridadesNota({ nota, admin }: { nota: { id: number; status: string; etapa_id: number | null }; admin: boolean }) {
  const lista = await prioridadesDaNota(nota.id);
  const abertas = lista.filter((p) => !p.resolvido_em);
  const emTramite = nota.status === "em_tramite" || nota.status === "reprovada";
  if (!abertas.length && (!admin || !emTramite)) return null;
  const op = admin && emTramite ? await opcoesPrioridade(nota) : null;
  const encerradas = lista.filter((p) => p.resolvido_em);
  return (
    <section className={`cartao p-5 ${abertas.length ? "border-l-4 border-l-amber-500" : ""}`} id="prioridades">
      <h2 className="text-[15px] font-semibold text-slate-900">Prioridades do administrador{abertas.length > 0 && <span className="ml-2 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">{abertas.length} aberta(s)</span>}</h2>
      <p className="mt-0.5 max-w-3xl text-xs text-slate-500">
        A NF continua na etapa em que está. Cada pendência aparece no topo da fila do setor que resolve e sai sozinha quando o documento é anexado ou a assinatura é feita.
        As assinaturas de um mesmo documento seguem a ordem do trâmite (no certificado: Estocagem → Perícia → Fiel de Suprimentos → Gestor; nos demais, a ordem das etapas): cada setor só vê o pedido quando chega a sua vez, e quem vem antes e ainda não assinou entra junto no pedido.
        <strong className="text-amber-800"> Enquanto houver pendência aberta, o setor atual não tramita a NF: só o administrador geral.</strong>
      </p>
      {abertas.length > 0 && (
        <ul className="mt-3 divide-y divide-amber-100 rounded-lg border border-amber-200 bg-amber-50/50 text-sm">
          {abertas.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
              <div>
                <p><strong className="text-slate-900">{p.rotulo}</strong> <span className="text-slate-600">· {p.etapa}</span>
                  {p.aguardando ? <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600" title="As assinaturas do documento seguem a ordem do trâmite">⏳ aguardando {p.aguardando}</span>
                    : p.tipo === "assinatura" ? <span className="ml-2 rounded bg-amber-400 px-1.5 py-0.5 text-[11px] font-semibold text-slate-900">✍ vez deste setor</span> : null}</p>
                <p className="text-xs text-slate-500">{p.observacao ? `${p.observacao} · ` : ""}por {p.criado_por_nome ?? "—"} em {dataHora(p.criado_em)}</p>
              </div>
              {admin && <CancelarPrioridade id={p.id} />}
            </li>
          ))}
        </ul>
      )}
      {op && <div className="mt-3"><NovaPrioridade notaId={nota.id} op={op} /></div>}
      {admin && encerradas.length > 0 && (
        <details className="mt-3 text-xs text-slate-600">
          <summary className="cursor-pointer font-medium text-slate-500">Pedidos encerrados ({encerradas.length})</summary>
          <ul className="mt-1 space-y-0.5 pl-4">
            {encerradas.map((p) => <li key={p.id}>{p.rotulo} · {p.etapa} — {SITUACAO[p.resolvido_como ?? ""] ?? p.resolvido_como} em {dataHora(p.resolvido_em!)}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Minha fila: os pedidos prioritários do administrador para este setor, no topo. */
export function PrioridadesFila({ itens }: { itens: Prioridade[] }) {
  if (!itens.length) return null;
  return (
    <section className="cartao overflow-hidden border-amber-300 ring-2 ring-amber-200">
      <div className="bg-amber-50 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">⚡ Prioridades do administrador ({itens.length})</h2>
        <p className="text-xs text-slate-500">Resolva primeiro. A NF continua na etapa em que está, mas fica travada (só o administrador tramita) até todas as pendências serem resolvidas. Cada pedido sai daqui sozinho quando o documento for anexado ou a assinatura for feita.</p>
      </div>
      <ul className="divide-y divide-slate-100">
        {itens.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="min-w-0">
              <p className="text-sm">
                <Link href={`/notas/${p.nota_id}#prioridades`} className="font-semibold text-marinha hover:underline">NF {p.numero}</Link>
                <span className="ml-2 text-slate-600">{p.empresa}</span>
                {p.nota_etapa && <span className="ml-2 text-xs text-slate-400">· NF em {p.nota_etapa}</span>}
              </p>
              <p className="mt-0.5 text-sm font-medium text-amber-900">{p.rotulo}</p>
              <p className="text-[11px] text-slate-500">{p.observacao ? `${p.observacao} · ` : ""}pedido por {p.criado_por_nome ?? "—"} em {dataHora(p.criado_em)}</p>
            </div>
            {p.tipo === "assinatura"
              ? <BotaoDocumentos notaId={p.nota_id} numero={p.numero} total={1} rotulo="Assinar" className="botao h-8 px-3 text-xs" />
              : <Link href={`/notas/${p.nota_id}#documentos`} className="botao h-8 px-3 text-xs">Anexar documento</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}
