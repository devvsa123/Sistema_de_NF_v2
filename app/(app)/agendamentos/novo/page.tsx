import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { Cabecalho, Voltar } from "@/components/ui";
import { EnviarPdfAgendamento } from "@/components/EnviarPdfAgendamento";
import { AvisoReservas } from "@/components/AvisoReservas";
import { reservasDoFornecedor } from "@/lib/agendamento";

export const metadata = { title: "Novo agendamento" };

/** Passo 1: o fornecedor envia o PDF da NF; o sistema lê os dados e abre o agendamento para completar. */
export default async function NovoAgendamento() {
  const u = await exigirUsuario();
  if (u.papel !== "empresa") redirect("/agendamentos");
  const reservas = u.empresa_cnpj ? await reservasDoFornecedor(u.empresa_cnpj) : [];
  return (
    <div className="max-w-3xl space-y-4">
      <Voltar href="/agendamentos">Agendamentos</Voltar>
      <Cabecalho titulo="Novo agendamento de entrega" descricao="Comece pela nota fiscal: o XML da NF-e (recomendado) ou o PDF da DANFE. O sistema lê os dados da NF (número, valor, itens e OC) e, no passo seguinte, você envia o laudo e as etiquetas e escolhe o horário." />
      <AvisoReservas reservas={reservas} novo={false} />
      <ol className="grid gap-2 text-sm sm:grid-cols-3">
        {[["1", "XML ou PDF da NF", "o sistema lê os dados"], ["2", "Laudo e etiquetas GS1", "PDF de cada um (laudo só se exigido)"], ["3", "Data, horário e declarações", "entre os dias com vaga"]].map(([n, t, d]) => (
          <li key={n} className="cartao flex items-center gap-3 p-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-marinha text-xs font-bold text-white">{n}</span>
            <span><strong className="block text-slate-800">{t}</strong><span className="text-xs text-slate-500">{d}</span></span>
          </li>
        ))}
      </ol>
      <div className="cartao p-5">
        <div className="mb-4 rounded-lg bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900 ring-1 ring-emerald-200">
          <strong>Recomendado: envie o XML da NF-e</strong> (o arquivo .xml autorizado que o seu sistema emissor gera). Os dados vêm da própria NF-e, sem erro de leitura,
          e o sistema monta a DANFE em PDF a partir dele. Se não tiver o XML, envie o PDF da DANFE.
        </div>
        <EnviarPdfAgendamento tipo="nf" rotulo="XML da NF-e ou PDF da DANFE *" botao="Ler a NF e continuar" aceitaXml
          ajuda="XML autorizado (com o protocolo da SEFAZ) ou o PDF da DANFE gerado pelo sistema emissor (com texto, não digitalizado). Uma NF por agendamento." />
      </div>
    </div>
  );
}
