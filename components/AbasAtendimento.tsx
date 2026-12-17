import Link from "next/link";

/** Abas do Atendimento (Depósito): conversas dos agendamentos e mensagens do Depósito às empresas. */
export function AbasAtendimento({ ativa }: { ativa: "agendamentos" | "empresas" }) {
  const aba = (chave: typeof ativa, href: string, rotulo: string) => (
    <Link href={href} className={`-mb-px border-b-2 px-4 py-2 text-sm ${ativa === chave ? "border-marinha font-semibold text-marinha" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{rotulo}</Link>
  );
  return (
    <nav className="flex gap-1 border-b border-slate-200">
      {aba("agendamentos", "/agendamentos/atendimento", "Conversas dos agendamentos")}
      {aba("empresas", "/comunicados", "Mensagens às empresas")}
    </nav>
  );
}
