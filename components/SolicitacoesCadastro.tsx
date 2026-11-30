import { listarSolicitacoes } from "@/lib/fornecedores";
import type { Usuario } from "@/lib/auth";
import { cnpj, dataHora } from "@/lib/format";
import { FormAcao } from "./FormAcao";
import { acaoAprovarSolicitacao, acaoRecusarSolicitacao } from "@/app/acoes/fornecedores";

/** Pedidos de acesso dos fornecedores (página pública de cadastro), já preenchidos: o administrador de usuários aprova ou recusa. */
export async function SolicitacoesCadastro({ u }: { u: Usuario }) {
  const lista = await listarSolicitacoes(u);
  if (!lista.length) return null;
  const pendentes = lista.filter((s) => s.status === "pendente");
  const decididas = lista.filter((s) => s.status !== "pendente");
  return (
    <section className={`cartao overflow-hidden ${pendentes.length ? "border-amber-300 ring-2 ring-amber-200" : ""}`}>
      <div className={`px-4 py-3 ${pendentes.length ? "bg-amber-50" : "bg-slate-50"}`}>
        <h2 className="text-sm font-semibold text-slate-900">Solicitações de acesso de fornecedores ({pendentes.length} aguardando)</h2>
        <p className="text-xs text-slate-500">Pedidos feitos pelos próprios fornecedores em “Solicite o cadastro da sua empresa”, na tela de login. Ao aprovar, o acesso é criado com o CNPJ como login, perfil Fornecedor e a senha que a empresa escolheu.</p>
      </div>
      {pendentes.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {pendentes.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 text-sm">
                <p><strong className="text-slate-900">{s.razao_social}</strong> <span className="text-slate-500">· CNPJ {cnpj(s.cnpj)}</span></p>
                <p className="text-slate-600">{s.responsavel} · {s.email} · {s.telefone}</p>
                <p className="text-xs text-slate-400">Pedido em {dataHora(s.criado_em)}{s.empresa_existente ? ` · empresa já conhecida no sistema como “${s.empresa_existente}”` : " · empresa ainda sem NF no sistema"}</p>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <FormAcao acao={acaoAprovarSolicitacao} botao="Aprovar acesso" classeBotao="botao h-9 text-sm" confirmar={`Liberar o acesso de ${s.razao_social}?`}>
                  <input type="hidden" name="id" value={s.id} />
                </FormAcao>
                <details className="relative">
                  <summary className="botao-sec h-9 cursor-pointer list-none text-sm">Recusar</summary>
                  <div className="absolute right-0 z-10 mt-1 w-72 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
                    <FormAcao acao={acaoRecusarSolicitacao} botao="Recusar solicitação" classeBotao="botao-perigo h-8 px-3 text-xs" className="space-y-2">
                      <input type="hidden" name="id" value={s.id} />
                      <label className="block"><span className="rotulo">Motivo (o fornecedor verá ao tentar entrar)</span><input name="motivo" required maxLength={300} className="campo" /></label>
                    </FormAcao>
                  </div>
                </details>
              </div>
            </li>
          ))}
        </ul>
      )}
      {decididas.length > 0 && (
        <details className="border-t border-slate-100 px-4 py-2 text-xs text-slate-600">
          <summary className="cursor-pointer font-medium text-slate-500">Decididas nos últimos 30 dias ({decididas.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {decididas.map((s) => <li key={s.id}>{s.razao_social} ({cnpj(s.cnpj)}) — {s.status === "aprovada" ? "aprovada" : `recusada: ${s.motivo}`} por {s.decidido_por} em {dataHora(s.decidido_em!)}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
