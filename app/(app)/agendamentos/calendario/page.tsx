import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { sql } from "@/lib/db";
import { agenda, type Agendamento } from "@/lib/agendamento";
import { Cabecalho, Voltar } from "@/components/ui";

export const metadata = { title: "Calendário de entregas" };

const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const COR: Record<string, string> = { solicitado: "bg-amber-100 text-amber-900", ajustes: "bg-orange-100 text-orange-900", confirmado: "bg-emerald-100 text-emerald-900", recebido: "bg-sky-100 text-sky-900", nao_compareceu: "bg-red-100 text-red-800" };

/** Calendário mensal das entregas (Depósito): vagas por dia e as entregas de cada janela. */
export default async function Calendario({ searchParams }: PageProps<"/agendamentos/calendario">) {
  const u = await exigirUsuario();
  if (u.papel === "empresa") redirect("/agendamentos");
  const sp = await searchParams;
  const hoje = new Date().toISOString().slice(0, 10);
  const mes = typeof sp.mes === "string" && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : hoje.slice(0, 7);
  const [ano, m] = mes.split("-").map(Number);
  const primeiro = `${mes}-01`;
  const ultimo = new Date(Date.UTC(ano, m, 0)).toISOString().slice(0, 10);
  const [dias, entregas] = await Promise.all([
    agenda(primeiro, ultimo),
    sql<(Pick<Agendamento, "id" | "codigo" | "empresa_nome" | "numero_nf" | "status" | "inicio"> & { dia: string })[]>`
      select id, codigo, empresa_nome, numero_nf, status, to_char(inicio, 'HH24:MI') as inicio, to_char(data, 'YYYY-MM-DD') as dia
      from agendamentos where data between ${primeiro}::date and ${ultimo}::date and status in ('solicitado', 'ajustes', 'confirmado', 'recebido', 'nao_compareceu')
      order by data, inicio, id`,
  ]);
  const outro = (n: number) => { const d = new Date(Date.UTC(ano, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const vazios = new Date(`${primeiro}T12:00:00Z`).getUTCDay();

  return (
    <div className="space-y-4">
      <Voltar href="/agendamentos">Agendamentos</Voltar>
      <Cabecalho titulo={`Calendário de entregas · ${MESES[m - 1]} de ${ano}`} descricao="Entregas por dia. A vaga é por fornecedor (cada um entrega quantas NF quiser no seu horário): o número mostra os fornecedores do dia e o limite. Cores: amarelo a conferir, laranja ajustes pedidos, verde confirmada, azul recebida, vermelho não compareceu.">
        <div className="flex gap-2">
          <Link href={`/agendamentos/calendario?mes=${outro(-1)}`} className="botao-sec">← Anterior</Link>
          <Link href="/agendamentos/calendario" className="botao-sec">Hoje</Link>
          <Link href={`/agendamentos/calendario?mes=${outro(1)}`} className="botao-sec">Próximo →</Link>
        </div>
      </Cabecalho>
      <div className="cartao overflow-x-auto p-2">
        <div className="grid min-w-[760px] grid-cols-7 gap-1">
          {SEMANA.map((s) => <div key={s} className="px-2 py-1 text-center text-xs font-semibold uppercase text-slate-500">{s}</div>)}
          {Array.from({ length: vazios }).map((_, i) => <div key={`v${i}`} />)}
          {dias.map((d) => {
            const lista = entregas.filter((e) => e.dia === d.data);
            const cap = d.janelas.reduce((s, j) => s + j.capacidade, 0);
            const ocup = d.janelas.reduce((s, j) => s + j.ocupadas, 0);
            return (
              <div key={d.data} className={`min-h-28 rounded-lg border p-1.5 ${d.data === hoje ? "border-marinha ring-2 ring-marinha/20" : "border-slate-200"} ${d.bloqueio || !cap ? "bg-slate-50" : "bg-white"}`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">{Number(d.data.slice(8))}</span>
                  {d.bloqueio ? <span className="truncate text-[10px] font-semibold text-red-700" title={d.bloqueio}>{d.bloqueio}</span>
                    : cap ? <span className={`text-[10px] font-semibold ${ocup >= cap ? "text-red-700" : "text-slate-500"}`} title="Fornecedores com entrega no dia / limite de fornecedores (cada um entrega quantas NF quiser)">{ocup}/{cap} forn.</span> : null}
                </div>
                <ul className="mt-1 space-y-0.5">
                  {lista.map((e) => (
                    <li key={e.id}>
                      <Link href={`/agendamentos/${e.id}`} className={`block truncate rounded px-1 py-0.5 text-[11px] ${COR[e.status] ?? "bg-slate-100"}`} title={`${e.empresa_nome} · NF ${e.numero_nf} · ${e.codigo}`}>
                        {e.inicio} {e.empresa_nome.split(" ")[0]} · NF {e.numero_nf}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
