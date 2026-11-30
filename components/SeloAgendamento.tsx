import { NOME_STATUS_AG, type StatusAgendamento } from "@/lib/agendamento";

const COR: Record<StatusAgendamento, string> = {
  rascunho: "bg-slate-50 text-slate-600 ring-slate-200",
  solicitado: "bg-amber-50 text-amber-800 ring-amber-200",
  ajustes: "bg-orange-50 text-orange-800 ring-orange-200",
  confirmado: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  recebido: "bg-sky-50 text-sky-800 ring-sky-200",
  recusado: "bg-red-50 text-red-700 ring-red-200",
  cancelado: "bg-slate-100 text-slate-500 ring-slate-200",
  nao_compareceu: "bg-red-50 text-red-700 ring-red-200",
};

export function SeloAgendamento({ status }: { status: StatusAgendamento }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${COR[status]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />{NOME_STATUS_AG[status]}
    </span>
  );
}
