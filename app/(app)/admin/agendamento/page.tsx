import { exigirAdmin } from "@/lib/auth";
import { bloqueios, configAgendamento, dataBR, janelas } from "@/lib/agendamento";
import { Cabecalho } from "@/components/ui";
import { FormAcao } from "@/components/FormAcao";
import { acaoBloquearDia, acaoDesbloquearDia, acaoEmailTeste, acaoSalvarCalendario } from "@/app/acoes/agendamento";
import { acaoReenviarAvisos } from "@/app/acoes/admin";
import { emailConfigurado } from "@/lib/email";
import { MODELOS_EMAIL, ultimosEmails } from "@/lib/avisos-email";
import { dataHora } from "@/lib/format";

const SITUACAO_EMAIL: Record<string, [string, string]> = {
  enviado: ["Enviado", "text-emerald-700"], erro: ["Erro", "text-red-700"], sem_destinatario: ["Sem e-mail cadastrado", "text-amber-700"], desativado: ["Envio desligado", "text-slate-500"],
};

export const metadata = { title: "Agendamento — Administração" };

const SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Horários de recebimento (janelas), capacidade, antecedência, validade do laudo e dias sem recebimento. */
export default async function AdminAgendamento() {
  await exigirAdmin();
  const [js, cfg, bl, emails] = await Promise.all([janelas(), configAgendamento(), bloqueios(), ultimosEmails()]);
  const comEmail = emailConfigurado();
  const linhas = [...js, ...Array.from({ length: 3 }, () => null)];
  return (
    <div className="max-w-4xl space-y-4">
      <Cabecalho titulo="Agendamento de entregas" descricao="Janelas de recebimento oferecidas aos fornecedores, quantas entregas cabem em cada uma e as regras do agendamento." />
      <div className="cartao p-5">
        <FormAcao acao={acaoSalvarCalendario} botao="Salvar" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="rotulo">Antecedência mínima (dias úteis)</span><input name="antecedencia" type="number" min={0} max={60} defaultValue={cfg.antecedencia} className="campo" /></label>
            <label className="block"><span className="rotulo">Agendar até quantos dias à frente</span><input name="horizonte" type="number" min={1} max={365} defaultValue={cfg.horizonte} className="campo" /></label>
            <label className="block"><span className="rotulo">Validade do laudo laboratorial (meses)</span><input name="laudo_meses" type="number" min={1} max={36} defaultValue={cfg.laudoMeses} className="campo" /></label>
          </div>
          <div className="overflow-x-auto">
            <table className="tabela">
              <thead><tr><th>Dia</th><th>Início</th><th>Fim</th><th title="Cada fornecedor entrega quantas NF quiser na sua vaga. O fornecedor não vê esse número: só os dias e horários com vaga.">Fornecedores por janela</th><th>Ativa</th></tr></thead>
              <tbody>
                {linhas.map((j, i) => (
                  <tr key={j?.id ?? `n${i}`}>
                    <td><input type="hidden" name="jid" value={j?.id ?? ""} />
                      <select name="dia" defaultValue={j?.dia_semana ?? 1} className="campo h-9 w-36">{SEMANA.map((s, k) => <option key={s} value={k}>{s}</option>)}</select></td>
                    <td><input name="inicio" type="time" defaultValue={j?.inicio ?? ""} className="campo h-9 w-32" /></td>
                    <td><input name="fim" type="time" defaultValue={j?.fim ?? ""} className="campo h-9 w-32" /></td>
                    <td><input name="capacidade" type="number" min={0} max={50} defaultValue={j?.capacidade ?? 2} className="campo h-9 w-24" /></td>
                    <td><input type="checkbox" name="ativo" value={i} defaultChecked={j ? j.ativo : true} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">As três linhas em branco criam janelas novas (preencha início e fim). Para tirar uma janela, desmarque “Ativa”. Entregas já marcadas não mudam.</p>
        </FormAcao>
      </div>
      <div className="cartao p-5">
        <h2 className="text-[15px] font-semibold text-slate-900">Dias sem recebimento</h2>
        <p className="text-xs text-slate-500">Feriados, inventário, manutenção: o dia some das opções dos fornecedores.</p>
        <FormAcao acao={acaoBloquearDia} botao="Bloquear dia" className="mt-3 flex flex-wrap items-end gap-2" classeBotao="botao h-9 text-sm">
          <label className="block"><span className="rotulo">Data</span><input name="data" type="date" required className="campo h-9" /></label>
          <label className="block min-w-64 flex-1"><span className="rotulo">Motivo</span><input name="motivo" required maxLength={200} className="campo h-9" placeholder="ex.: feriado, inventário" /></label>
        </FormAcao>
        {bl.length > 0 && (
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {bl.map((b) => (
              <li key={b.data} className="flex items-center justify-between gap-2 py-1.5">
                <span><strong>{dataBR(b.data)}</strong> · {b.motivo}</span>
                <FormAcao acao={acaoDesbloquearDia} botao="Remover" classeBotao="text-xs font-medium text-red-700 hover:underline">
                  <input type="hidden" name="data" value={b.data} />
                </FormAcao>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="cartao p-5">
        <h2 className="text-[15px] font-semibold text-slate-900">E-mails automáticos aos fornecedores</h2>
        <p className="text-xs text-slate-500">
          Cópia por e-mail dos avisos do agendamento (confirmação, data alterada, ajustes, recusa, nova mensagem do Depósito, vaga reservada, chegada, não comparecimento e cancelamento pelo Depósito), enviada pela conta Gmail da ferramenta para o e-mail de contato do agendamento e dos usuários da empresa. O e-mail diz que é automático e nunca mostra quem do Depósito fez a ação.
        </p>
        <p className={`mt-2 text-sm font-semibold ${comEmail ? "text-emerald-700" : "text-amber-700"}`}>
          {comEmail ? `✔ Envio ligado (${process.env.SMTP_USUARIO})${process.env.EMAIL_RESPONDER_PARA ? ` · respostas vão para ${process.env.EMAIL_RESPONDER_PARA}` : ""}` : "Envio desligado: configure SMTP_USUARIO e SMTP_SENHA na Vercel (veja o manual)."}
        </p>
        {comEmail && (
          <FormAcao acao={acaoEmailTeste} botao="Enviar e-mail de teste" className="mt-3 flex flex-wrap items-end gap-2" classeBotao="botao h-9 text-sm">
            <label className="block min-w-64 flex-1"><span className="rotulo">Enviar para</span><input name="para" type="email" required maxLength={200} className="campo h-9" placeholder="seu e-mail" /></label>
            <label className="block"><span className="rotulo">Modelo</span>
              <select name="modelo" defaultValue="todos" className="campo h-9">
                <option value="todos">Todos os modelos ({MODELOS_EMAIL.length} e-mails)</option>
                {MODELOS_EMAIL.map(([t, r]) => <option key={t} value={t}>{r}</option>)}
              </select>
            </label>
          </FormAcao>
        )}
        {emails.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-slate-500"><tr><th className="py-1 pr-2">Quando</th><th className="pr-2">Assunto</th><th className="pr-2">Para</th><th>Situação</th></tr></thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {emails.map((e) => {
                  const [rotulo, cor] = SITUACAO_EMAIL[e.situacao] ?? [e.situacao, ""];
                  return (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap py-1 pr-2">{dataHora(e.criado_em)}</td>
                      <td className="pr-2">{e.assunto}</td>
                      <td className="pr-2">{e.para || "—"}</td>
                      <td className={`font-semibold ${cor}`} title={e.erro ?? undefined}>
                        {rotulo}{e.erro ? ` (${e.erro.slice(0, 80)})` : ""}
                        {e.reenviado_em ? <span className="block font-normal text-slate-500">reenviado {dataHora(e.reenviado_em)}{e.reenviado_por ? ` por ${e.reenviado_por}` : ""}</span>
                          : (e.situacao === "sem_destinatario" || e.situacao === "erro") && e.tipo !== "teste" && (
                            <FormAcao acao={acaoReenviarAvisos} botao="Reenviar" classeBotao="block text-xs font-semibold text-marinha hover:underline">
                              <input type="hidden" name="id" value={e.id} />
                            </FormAcao>
                          )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
