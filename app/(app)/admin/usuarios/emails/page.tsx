import Link from "next/link";
import { exigirGestorUsuarios } from "@/lib/auth";
import { emailsDosFornecedores, type EmailFornecedor } from "@/lib/emails-fornecedores";
import { acaoCopiarEmailsAgendamento, acaoReenviarAvisos } from "@/app/acoes/admin";
import { FormAcao } from "@/components/FormAcao";
import { Cabecalho, Indicador, Voltar } from "@/components/ui";
import { cnpj, dataHora } from "@/lib/format";

export const metadata = { title: "E-mails dos fornecedores — Administração" };

const FILTROS = [
  { valor: "", rotulo: "Todos" }, { valor: "pendentes", rotulo: "Com aviso não entregue" }, { valor: "sem_email", rotulo: "Sem nenhum e-mail" }, { valor: "so_agendamento", rotulo: "Só no agendamento" }, { valor: "cadastrado", rotulo: "Com e-mail no cadastro" },
];
const SITUACAO_ENVIO: Record<string, [string, string]> = {
  enviado: ["enviado", "text-emerald-700"], erro: ["erro no envio", "text-red-700"], sem_destinatario: ["sem destinatário", "text-red-700"], desativado: ["envio desativado", "text-slate-500"],
};

export default async function EmailsFornecedores({ searchParams }: PageProps<"/admin/usuarios/emails">) {
  await exigirGestorUsuarios();
  const sp = await searchParams;
  const filtro = typeof sp.f === "string" ? sp.f : "";
  const inativos = sp.inativos === "1";
  const todos = (await emailsDosFornecedores()).filter((f) => inativos || f.ativo);
  const conta = (s: EmailFornecedor["situacao"]) => todos.filter((f) => f.situacao === s).length;
  const lista = todos.filter((f) => !filtro || (filtro === "pendentes" ? f.pendentes.length > 0 : f.situacao === filtro));
  const pendentes = todos.reduce((s, f) => s + f.pendentes.length, 0);
  const reenviaveis = todos.filter((f) => f.situacao !== "sem_email").reduce((s, f) => s + f.pendentes.length, 0);
  const qs = (f: string) => `/admin/usuarios/emails?${new URLSearchParams({ ...(f ? { f } : {}), ...(inativos ? { inativos: "1" } : {}) })}`;
  const copiaveis = conta("so_agendamento");

  return (
    <div className="space-y-4">
      <Voltar href="/admin/usuarios">Usuários</Voltar>
      <Cabecalho titulo="E-mails dos fornecedores" descricao="Os avisos automáticos (confirmação, ajustes, mensagens, mudança de data etc.) vão para o e-mail do cadastro do fornecedor e para o e-mail de contato informado no próprio agendamento. Fornecedor sem nenhum dos dois não recebe aviso.">
        <a href={`/admin/usuarios/emails/planilha${inativos ? "?inativos=1" : ""}`} className="botao-sec">Baixar planilha (CSV)</a>
      </Cabecalho>

      {typeof sp.reenvio === "string" && <p role="status" className="rounded-lg bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">{sp.reenvio}</p>}
      {typeof sp.copiados === "string" && (
        <p role="status" className="rounded-lg bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {Number(sp.copiados) ? `E-mail copiado para o cadastro de ${sp.copiados} fornecedor(es).` : "Nenhum fornecedor para atualizar."}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador titulo="Fornecedores" valor={todos.length} detalhe={inativos ? "ativos e inativos" : "ativos"} />
        <Indicador titulo="Com e-mail no cadastro" valor={conta("cadastrado")} cor="text-emerald-700" />
        <Indicador titulo="Só no agendamento" valor={copiaveis} cor={copiaveis ? "text-amber-600" : undefined} detalhe="recebem só os avisos desses agendamentos" />
        <Indicador titulo="Sem nenhum e-mail" valor={conta("sem_email")} cor={conta("sem_email") ? "text-red-600" : "text-emerald-600"} detalhe="não recebem aviso" />
      </div>

      {copiaveis > 0 && (
        <div className="cartao flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50/60 px-4 py-3">
          <p className="flex-1 text-sm text-amber-900"><strong>{copiaveis}</strong> fornecedor(es) não têm e-mail no cadastro, mas informaram um e-mail de contato no agendamento. Copie para o cadastro para que recebam todos os avisos.</p>
          <FormAcao acao={acaoCopiarEmailsAgendamento} botao="Copiar para o cadastro" classeBotao="botao h-9 text-sm" className="flex flex-wrap items-center gap-2"
            confirmar={`Copiar o e-mail informado no agendamento para o cadastro de ${copiaveis} fornecedor(es)?`} />
        </div>
      )}

      {pendentes > 0 && (
        <div className="cartao flex flex-wrap items-center gap-3 border-red-200 bg-red-50/60 px-4 py-3">
          <p className="flex-1 text-sm text-red-900">
            <strong>{pendentes}</strong> aviso(s) não chegaram aos fornecedores (sem e-mail cadastrado na época ou erro no envio).
            {reenviaveis > 0 ? <> <strong>{reenviaveis}</strong> são de fornecedores que agora têm e-mail e podem ser reenviados.</> : " Cadastre o e-mail do fornecedor e reenvie."}
          </p>
          {reenviaveis > 0 && (
            <FormAcao acao={acaoReenviarAvisos} botao={`Reenviar ${reenviaveis} aviso(s)`} classeBotao="botao h-9 text-sm" className="flex flex-wrap items-center gap-2"
              confirmar={`Reenviar ${reenviaveis} aviso(s) não entregues aos fornecedores que agora têm e-mail?`}>
              <input type="hidden" name="voltar" value="/admin/usuarios/emails" />
            </FormAcao>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {FILTROS.map((f) => (
          <Link key={f.valor} href={qs(f.valor)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ring-inset ${filtro === f.valor ? "bg-marinha text-white ring-marinha" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50"}`}>{f.rotulo}</Link>
        ))}
        <Link href={`/admin/usuarios/emails?${new URLSearchParams({ ...(filtro ? { f: filtro } : {}), ...(inativos ? {} : { inativos: "1" }) })}`} className="ml-auto text-sm text-marinha hover:underline">
          {inativos ? "Esconder inativos" : "Mostrar inativos"}
        </Link>
      </div>

      <div className="cartao overflow-x-auto">
        <table className="tabela text-sm">
          <thead><tr><th>Fornecedor</th><th>E-mail no cadastro</th><th>Informado no agendamento</th><th className="text-right">Agend.</th><th>Último aviso</th><th>Não entregues</th><th></th></tr></thead>
          <tbody>
            {lista.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-slate-500">Nenhum fornecedor nesta lista.</td></tr>}
            {lista.map((f) => (
              <tr key={f.id} className={`align-top ${f.ativo ? "" : "opacity-60"}`}>
                <td className="min-w-56">
                  <span className="font-medium text-slate-900">{f.nome}</span>
                  <span className="block font-mono text-[11px] text-slate-500">{cnpj(f.cnpj)}{!f.ativo && " · inativo"}{!f.acessou && " · nunca entrou"}</span>
                  {f.telefone && <span className="block text-[11px] text-slate-500">{f.telefone}</span>}
                </td>
                <td className="min-w-48">
                  {f.cadastro.length ? f.cadastro.map((e) => <span key={e} className="block">{e}</span>)
                    : <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase ${f.situacao === "sem_email" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>sem e-mail</span>}
                </td>
                <td className="min-w-48 text-slate-600">
                  {f.agendamento.length ? f.agendamento.map((e) => <span key={e} className="block">{e}</span>) : <span className="text-slate-400">—</span>}
                  {!f.cadastro.length && f.agendamento.length > 0 && (
                    <FormAcao acao={acaoCopiarEmailsAgendamento} botao="Copiar para o cadastro" classeBotao="mt-1 text-xs font-medium text-marinha hover:underline">
                      <input type="hidden" name="id" value={f.id} />
                    </FormAcao>
                  )}
                </td>
                <td className="text-right tabular-nums">{f.agendamentos}</td>
                <td className="whitespace-nowrap text-xs">
                  {f.ultimo ? <><span className={SITUACAO_ENVIO[f.ultimo.situacao]?.[1]}>{SITUACAO_ENVIO[f.ultimo.situacao]?.[0] ?? f.ultimo.situacao}</span><span className="block text-slate-400">{dataHora(f.ultimo.em)}</span></> : <span className="text-slate-400">—</span>}
                </td>
                <td className="min-w-40 text-xs">
                  {f.pendentes.length ? (
                    <>
                      <details>
                        <summary className="cursor-pointer font-semibold text-red-700">{f.pendentes.length} aviso(s)</summary>
                        <ul className="mt-1 space-y-0.5 text-slate-600">{f.pendentes.map((p) => <li key={p.id}>{dataHora(p.criado_em)} · {p.assunto.replace(/^\[DepFMRJ\]\s*/, "")}</li>)}</ul>
                      </details>
                      {f.situacao !== "sem_email" ? (
                        <FormAcao acao={acaoReenviarAvisos} botao="Reenviar" classeBotao="mt-1 text-xs font-semibold text-marinha hover:underline">
                          <input type="hidden" name="cnpj" value={f.cnpj} /><input type="hidden" name="voltar" value="/admin/usuarios/emails" />
                        </FormAcao>
                      ) : <span className="mt-1 block text-[11px] text-slate-500">cadastre o e-mail para reenviar</span>}
                    </>
                  ) : <span className="text-slate-400">—</span>}
                </td>
                <td className="whitespace-nowrap text-right"><Link href={`/admin/usuarios/${f.id}`} className="font-medium text-marinha hover:underline">Editar</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
