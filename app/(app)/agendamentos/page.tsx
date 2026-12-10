import Link from "next/link";
import { exigirUsuario } from "@/lib/auth";
import { contarPendentes, dataBR, listarAgendamentos, limparRascunhos, NOME_STATUS_AG, podeAnalisarAgendamento, reservasDoFornecedor } from "@/lib/agendamento";
import { AvisoReservas } from "@/components/AvisoReservas";
import { Cabecalho, Indicador, Vazio } from "@/components/ui";
import { SeloAgendamento } from "@/components/SeloAgendamento";
import { dataHora, moeda } from "@/lib/format";

export const metadata = { title: "Agendamentos de entrega" };

const FILTROS = [
  { valor: "ativos", rotulo: "Em andamento" }, { valor: "solicitado", rotulo: "A conferir" }, { valor: "ajustes", rotulo: "Com ajustes pedidos" },
  { valor: "confirmado", rotulo: "Confirmados" }, { valor: "recebido", rotulo: "Recebidos" }, { valor: "", rotulo: "Todos" },
];

export default async function Agendamentos({ searchParams }: PageProps<"/agendamentos">) {
  const u = await exigirUsuario();
  const sp = await searchParams;
  const fornecedor = u.papel === "empresa";
  const status = typeof sp.status === "string" ? sp.status : fornecedor ? "" : "ativos";
  const q = typeof sp.q === "string" ? sp.q : "";
  await limparRascunhos();
  const [lista, analista, pend, reservas] = await Promise.all([listarAgendamentos(u, { status, q }), podeAnalisarAgendamento(u), fornecedor ? null : contarPendentes(),
    fornecedor && u.empresa_cnpj ? reservasDoFornecedor(u.empresa_cnpj) : Promise.resolve([])]);
  const qs = (s: string) => `/agendamentos?${new URLSearchParams({ ...(s ? { status: s } : { status: "" }), ...(q ? { q } : {}) })}`;

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Agendamentos de entrega" descricao={fornecedor
        ? "Agende a entrega das suas NF no Depósito: envie a NF, o laudo laboratorial e as etiquetas GS1 e escolha um horário livre. O Depósito confere tudo antes e confirma a data."
        : "Pedidos de entrega dos fornecedores. Confira a NF, o laudo e as etiquetas antes da entrega, confirme a data ou peça ajustes. No dia, o Pré-Recebimento confirma a chegada e a NF entra no trâmite."}>
        <div className="flex flex-wrap gap-2">
          {!fornecedor && <Link href="/agendamentos/calendario" className="botao-sec">Calendário</Link>}
          {!fornecedor && <Link href="/notas/agendadas" className="botao-sec">NF agendadas por dia</Link>}
          {u.papel === "admin" && <Link href="/admin/agendamento" className="botao-sec">Horários e regras</Link>}
          {fornecedor && <Link href="/agendamentos/novo" className="botao">+ Novo agendamento</Link>}
        </div>
      </Cabecalho>

      <AvisoReservas reservas={reservas} />

      {pend && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Indicador titulo="Aguardando conferência" valor={pend.analisar} cor={pend.analisar ? "text-amber-600" : "text-emerald-600"} />
          <Indicador titulo="Chegadas previstas até hoje" valor={pend.chegadas} />
          <Indicador titulo="Mensagens de fornecedores sem resposta" valor={pend.responder} cor={pend.responder ? "text-amber-600" : "text-emerald-600"} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {FILTROS.map((f) => (
          <Link key={f.valor} href={qs(f.valor)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-inset ${status === f.valor ? "bg-marinha text-white ring-marinha" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}>{f.rotulo}</Link>
        ))}
        <form action="/agendamentos" className="ml-auto flex gap-2">
          <input type="hidden" name="status" value={status} />
          <input name="q" defaultValue={q} className="campo h-9 w-56" placeholder={fornecedor ? "NF, OC ou código" : "Empresa, CNPJ, NF, OC ou código"} />
          <button className="botao-sec h-9 text-sm">Buscar</button>
        </form>
      </div>

      {lista.length === 0 ? (
        <Vazio>{fornecedor ? <>Nenhum agendamento. Clique em <strong>+ Novo agendamento</strong> e envie o PDF da NF para começar.</> : "Nenhum agendamento com esses filtros."}</Vazio>
      ) : (
        <div className="cartao overflow-x-auto">
          <table className="tabela">
            <thead><tr><th>Código</th>{!fornecedor && <th>Fornecedor</th>}<th>NF</th><th>OC</th><th className="text-right">Valor</th><th>Entrega</th><th>Situação</th><th>Atualizado</th></tr></thead>
            <tbody>
              {lista.map((a) => (
                <tr key={a.id} className={a.status === "solicitado" && analista ? "bg-amber-50/60" : ""}>
                  <td><Link href={`/agendamentos/${a.id}`} className="font-mono font-semibold text-marinha hover:underline">{a.codigo}</Link></td>
                  {!fornecedor && <td className="min-w-48">{a.empresa_nome}</td>}
                  <td className="whitespace-nowrap">{a.numero_nf}{a.nota_id && <Link href={`/notas/${a.nota_id}`} className="ml-2 text-xs text-marinha hover:underline">ver NF</Link>}</td>
                  <td>{a.oc ?? "—"}</td>
                  <td className="whitespace-nowrap text-right tabular-nums">{a.valor ? moeda(a.valor) : "—"}</td>
                  <td className="whitespace-nowrap">{a.data ? <>{dataBR(a.data)} <span className="text-xs text-slate-500">{a.inicio}–{a.fim}</span></> : <span className="text-slate-400">a escolher</span>}</td>
                  <td>
                    <SeloAgendamento status={a.status} />
                    {(a.status === "ajustes" || a.status === "recusado") && a.motivo && <span className="mt-1 block max-w-64 whitespace-normal text-xs text-orange-800">{a.motivo}</span>}
                    {/* conversa: destaca quando a última mensagem é do outro lado (aguardando resposta) */}
                    {!!a.mensagens && (
                      <Link href={`/agendamentos/${a.id}#conversa`} className={`mt-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${a.ultima_do_fornecedor === !fornecedor ? "bg-amber-400 text-slate-900" : "bg-slate-100 text-slate-600"}`}>
                        💬 {a.mensagens}{a.ultima_do_fornecedor === !fornecedor ? (fornecedor ? " · nova mensagem do Depósito" : " · aguardando resposta") : ""}
                      </Link>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-xs text-slate-500">{dataHora(a.atualizado_em)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-400">Situações: {Object.values(NOME_STATUS_AG).join(" · ")}.</p>
    </div>
  );
}
