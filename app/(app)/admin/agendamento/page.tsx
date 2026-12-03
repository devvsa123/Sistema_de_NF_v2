import { exigirAdmin } from "@/lib/auth";
import { bloqueios, configAgendamento, dataBR, janelas } from "@/lib/agendamento";
import { Cabecalho } from "@/components/ui";
import { FormAcao } from "@/components/FormAcao";
import { acaoBloquearDia, acaoDesbloquearDia, acaoSalvarCalendario } from "@/app/acoes/agendamento";

export const metadata = { title: "Agendamento — Administração" };

const SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Horários de recebimento (janelas), capacidade, antecedência, validade do laudo e dias sem recebimento. */
export default async function AdminAgendamento() {
  await exigirAdmin();
  const [js, cfg, bl] = await Promise.all([janelas(), configAgendamento(), bloqueios()]);
  const linhas = [...js, ...Array.from({ length: 3 }, () => null)];
  return (
    <div className="max-w-4xl space-y-4">
      <Cabecalho titulo="Agendamento de entregas" descricao="Janelas de recebimento oferecidas aos fornecedores, quantas entregas cabem em cada uma e as regras do agendamento." />
      <div className="cartao p-5">
        <FormAcao acao={acaoSalvarCalendario} botao="Salvar" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="rotulo">Antecedência mínima (dias)</span><input name="antecedencia" type="number" min={0} max={60} defaultValue={cfg.antecedencia} className="campo" /></label>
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
    </div>
  );
}
