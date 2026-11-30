import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { Cabecalho, Voltar } from "@/components/ui";
import { EnviarPdfAgendamento } from "@/components/EnviarPdfAgendamento";

export const metadata = { title: "Novo agendamento" };

/** Passo 1: o fornecedor envia o PDF da NF; o sistema lê os dados e abre o agendamento para completar. */
export default async function NovoAgendamento() {
  const u = await exigirUsuario();
  if (u.papel !== "empresa") redirect("/agendamentos");
  return (
    <div className="max-w-3xl space-y-4">
      <Voltar href="/agendamentos">Agendamentos</Voltar>
      <Cabecalho titulo="Novo agendamento de entrega" descricao="Comece pelo PDF da nota fiscal. O sistema lê os dados da NF (número, valor, itens e OC) e, no passo seguinte, você envia o laudo e as etiquetas e escolhe o horário." />
      <ol className="grid gap-2 text-sm sm:grid-cols-3">
        {[["1", "PDF da NF", "o sistema lê os dados"], ["2", "Laudo e etiquetas GS1", "PDF de cada um"], ["3", "Data e horário", "entre as vagas livres"]].map(([n, t, d]) => (
          <li key={n} className="cartao flex items-center gap-3 p-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-marinha text-xs font-bold text-white">{n}</span>
            <span><strong className="block text-slate-800">{t}</strong><span className="text-xs text-slate-500">{d}</span></span>
          </li>
        ))}
      </ol>
      <div className="cartao p-5">
        <EnviarPdfAgendamento tipo="nf" rotulo="PDF da nota fiscal (DANFE) *" botao="Ler a NF e continuar"
          ajuda="Use o PDF da DANFE gerado pelo seu sistema emissor (com texto, não digitalizado). Uma NF por agendamento." />
      </div>
    </div>
  );
}
