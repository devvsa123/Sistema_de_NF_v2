import Link from "next/link";
import type { ReservaFornecedor } from "@/lib/agendamento";

const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const dia = (iso: string) => `${SEMANA[new Date(`${iso}T12:00:00Z`).getUTCDay()]}, ${iso.split("-").reverse().join("/")}`;

/** Para o fornecedor: vagas que o Depósito reservou para ele, aguardando o envio da NF. */
export function AvisoReservas({ reservas, novo = true }: { reservas: ReservaFornecedor[]; novo?: boolean }) {
  if (!reservas.length) return null;
  return (
    <div className="rounded-xl border border-dashed border-violet-400 bg-violet-50 px-4 py-3 text-sm text-violet-950">
      <p className="font-semibold">📅 O Depósito reservou {reservas.length === 1 ? "uma vaga" : `${reservas.length} vagas`} para a sua entrega:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {reservas.map((r) => (
          <li key={r.id}><strong>{dia(r.data)}</strong>, {r.inicio < "12:00" ? "manhã" : "tarde"} ({r.inicio}–{r.fim}){r.obs ? ` · ${r.obs}` : ""}</li>
        ))}
      </ul>
      <p className="mt-1.5">Envie a NF{novo ? <> em <Link href="/agendamentos/novo" className="font-semibold underline">+ Novo agendamento</Link></> : ""} e, na escolha do horário, marque o horário reservado (ele aparece como “Reservado para você”).</p>
    </div>
  );
}
