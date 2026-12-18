import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { sql } from "@/lib/db";
import { agenda, fornecedoresParaReserva, podeAnalisarAgendamento, type Agendamento, type DiaAgenda } from "@/lib/agendamento";
import { cnpj as fmtCnpj } from "@/lib/format";
import { textoVolumes, volumesConfirmadosPorDia, type VolumesDia } from "@/lib/volumes-agenda";
import { Cabecalho, Voltar } from "@/components/ui";
import { FormAcao } from "@/components/FormAcao";
import { acaoBloquearDia, acaoBloquearHorario, acaoCancelarReserva, acaoDesbloquearDia, acaoDesbloquearHorario, acaoReservarVaga } from "@/app/acoes/agendamento";

export const metadata = { title: "Calendário de entregas" };

const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const SEMANA_LONGA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const COR: Record<string, string> = { solicitado: "bg-amber-100 text-amber-900", ajustes: "bg-orange-100 text-orange-900", confirmado: "bg-emerald-100 text-emerald-900", recebido: "bg-sky-100 text-sky-900", nao_compareceu: "bg-red-100 text-red-800" };
const RESERVA = "border border-dashed border-violet-400 bg-violet-50 text-violet-900";
const br = (iso: string) => iso.split("-").reverse().join("/");
const periodo = (inicio: string) => (inicio < "12:00" ? "Manhã" : "Tarde");

type Entrega = Pick<Agendamento, "id" | "codigo" | "empresa_nome" | "numero_nf" | "status" | "inicio"> & { dia: string; janela_id: number | null };

/** Painel do dia escolhido: bloquear/desbloquear e reservar vaga para um fornecedor. */
function PainelDia({ d, entregas, mes, hoje, fornecedores, vol }: {
  d: DiaAgenda; entregas: Entrega[]; mes: string; hoje: string; fornecedores: { cnpj: string; nome: string; login: boolean }[]; vol?: VolumesDia;
}) {
  const semana = SEMANA_LONGA[new Date(`${d.data}T12:00:00Z`).getUTCDay()];
  const passado = d.data < hoje;
  const pendentes = d.reservas.filter((r) => !r.usada);
  return (
    <section id="dia" className="cartao scroll-mt-20 p-4 ring-2 ring-marinha/20">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{br(d.data)} <span className="font-normal text-slate-500">· {semana}</span></h2>
          {d.bloqueio && <p className="mt-0.5 text-sm font-semibold text-red-700">Dia bloqueado: {d.bloqueio}</p>}
          {d.exclusivoDe && <p className="mt-0.5 text-sm font-semibold text-violet-800">Dia exclusivo de {d.exclusivoDe}</p>}
          <p className="mt-1 text-sm text-slate-700">📦 Confirmadas no dia: <strong>{textoVolumes(vol)}</strong></p>
        </div>
        <Link href={`/agendamentos/calendario?mes=${mes}`} className="botao-sec h-9 text-sm">Fechar</Link>
      </div>

      {/* vagas e entregas por horário */}
      {d.janelas.length === 0 ? <p className="mt-3 text-sm text-slate-500">Não há horário de recebimento neste dia da semana.</p> : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {d.janelas.map((j) => {
            const lista = entregas.filter((e) => e.janela_id === j.id);
            const res = pendentes.filter((r) => r.janela_id === j.id);
            return (
              <div key={j.id} className={`rounded-lg border p-3 ${j.bloqueio ? "border-red-200 bg-red-50/50" : "border-slate-200"}`}>
                <p className="flex items-center justify-between text-sm font-semibold text-slate-800">
                  <span>{periodo(j.inicio)} · {j.inicio}–{j.fim}</span>
                  {j.bloqueio ? <span className="text-xs text-red-700">Horário bloqueado</span>
                    : <span className={`text-xs ${j.ocupadas >= j.capacidade ? "text-red-700" : "text-slate-500"}`}>{j.ocupadas}/{j.capacidade} fornecedor(es)</span>}
                </p>
                {vol?.porJanela[j.id] && <p className="mt-0.5 text-xs text-emerald-800">📦 Confirmadas: {textoVolumes(vol.porJanela[j.id])}</p>}
                {j.bloqueio && <p className="mt-1 text-xs text-red-700">Motivo: {j.bloqueio}. Ninguém novo agenda neste horário.</p>}
                <ul className="mt-2 space-y-1">
                  {!j.bloqueio && lista.length === 0 && res.length === 0 && <li className="text-xs text-slate-400">Vaga livre.</li>}
                  {lista.map((e) => (
                    <li key={e.id}><Link href={`/agendamentos/${e.id}`} className={`block truncate rounded px-2 py-1 text-xs ${COR[e.status] ?? "bg-slate-100"}`}>{e.empresa_nome} · NF {e.numero_nf}</Link></li>
                  ))}
                  {res.map((r) => (
                    <li key={r.id} className={`rounded px-2 py-1 text-xs ${RESERVA}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold">Reservada: {r.empresa_nome}{r.exclusivo ? " (dia exclusivo)" : ""}</p>
                          <p className="text-violet-800">Aguardando o fornecedor enviar a NF · por {r.criado_por}{r.obs ? ` · ${r.obs}` : ""}</p>
                        </div>
                        <FormAcao acao={acaoCancelarReserva} botao="Cancelar" classeBotao="shrink-0 text-xs font-semibold text-red-700 underline cursor-pointer" confirmar={`Cancelar a reserva de ${r.empresa_nome}?`}>
                          <input type="hidden" name="id" value={r.id} />
                        </FormAcao>
                      </div>
                    </li>
                  ))}
                </ul>
                {!passado && !d.bloqueio && (j.bloqueio ? (
                  <FormAcao acao={acaoDesbloquearHorario} botao="Desbloquear este horário" className="mt-2 space-y-1" classeBotao="text-xs font-semibold text-marinha underline cursor-pointer">
                    <input type="hidden" name="data" value={d.data} /><input type="hidden" name="janela" value={j.id} />
                  </FormAcao>
                ) : (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-semibold text-red-700 underline">Bloquear só este horário</summary>
                    <FormAcao acao={acaoBloquearHorario} botao="Bloquear horário" className="mt-1 flex flex-wrap items-end gap-2 [&>p]:basis-full" classeBotao="botao-perigo h-9 text-sm">
                      <input type="hidden" name="data" value={d.data} /><input type="hidden" name="janela" value={j.id} />
                      <input name="motivo" required maxLength={200} className="campo h-9 min-w-0 flex-1 text-sm" placeholder="Motivo (ex.: expediente reduzido)" />
                    </FormAcao>
                  </details>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {!passado && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          {/* reservar vaga */}
          {d.janelas.some((j) => !j.bloqueio) && !d.bloqueio && (
            <FormAcao acao={acaoReservarVaga} botao="Reservar vaga" className="space-y-2 rounded-lg border border-violet-200 bg-violet-50/40 p-3" classeBotao="botao h-10">
              <h3 className="text-sm font-semibold text-slate-900">Reservar vaga para um fornecedor</h3>
              <p className="text-xs text-slate-600">Para entrega já combinada (ex.: por e-mail): a vaga fica marcada e o fornecedor só completa os dados da NF, escolhendo este horário. Para o fornecedor, a reserva aparece só como “do Depósito”: ele não vê quem reservou nem a observação.</p>
              <input type="hidden" name="data" value={d.data} />
              <label className="block"><span className="rotulo">Fornecedor *</span>
                <input name="fornecedor" list="fornecedores" required className="campo" placeholder="Digite o nome ou o CNPJ" autoComplete="off" />
              </label>
              <datalist id="fornecedores">
                {fornecedores.map((f) => <option key={f.cnpj} value={`${f.nome} · ${fmtCnpj(f.cnpj)}`}>{f.login ? "tem acesso ao sistema" : "sem acesso ao sistema"}</option>)}
              </datalist>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block"><span className="rotulo">Horário *</span>
                  <select name="janela" required className="campo" defaultValue={d.janelas.find((j) => j.livres > 0)?.id ?? d.janelas.find((j) => !j.bloqueio)?.id}>
                    {d.janelas.filter((j) => !j.bloqueio).map((j) => <option key={j.id} value={j.id}>{periodo(j.inicio)} · {j.inicio}–{j.fim} ({j.ocupadas}/{j.capacidade}{j.livres > 0 ? "" : " · lotado"})</option>)}
                  </select>
                </label>
                <label className="block"><span className="rotulo">Nome <span className="font-normal normal-case text-slate-500">(só se o CNPJ não está na lista)</span></span>
                  <input name="nome" maxLength={200} className="campo" />
                </label>
              </div>
              <label className="block"><span className="rotulo">Observação <span className="font-normal normal-case text-slate-500">(interna: o fornecedor não vê)</span></span><input name="obs" maxLength={300} className="campo" placeholder="ex.: combinado por e-mail em 05/12" /></label>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" name="exclusivo" value="1" className="mt-0.5" />
                <span><strong>Dia exclusivo deste fornecedor</strong>: os outros fornecedores não verão vagas neste dia.</span>
              </label>
            </FormAcao>
          )}
          {/* bloquear / desbloquear */}
          {d.bloqueio ? (
            <FormAcao acao={acaoDesbloquearDia} botao="Desbloquear o dia" className="space-y-2 rounded-lg border border-slate-200 p-3" classeBotao="botao-sec h-10">
              <h3 className="text-sm font-semibold text-slate-900">Dia bloqueado</h3>
              <p className="text-xs text-slate-600">Motivo: {d.bloqueio}. Desbloqueando, os fornecedores voltam a ver as vagas do dia.</p>
              <input type="hidden" name="data" value={d.data} />
            </FormAcao>
          ) : (
            <FormAcao acao={acaoBloquearDia} botao="Bloquear o dia" className="space-y-2 self-start rounded-lg border border-red-200 bg-red-50/40 p-3" classeBotao="botao-perigo h-10">
              <h3 className="text-sm font-semibold text-slate-900">Bloquear o dia</h3>
              <p className="text-xs text-slate-600">Ninguém agenda neste dia. As entregas já marcadas continuam (remarque-as, se for o caso).</p>
              <input type="hidden" name="data" value={d.data} />
              <label className="block"><span className="rotulo">Motivo *</span><input name="motivo" required maxLength={200} className="campo" placeholder="ex.: feriado, inventário, recesso" /></label>
            </FormAcao>
          )}
        </div>
      )}
    </section>
  );
}

/** Calendário mensal das entregas (Depósito): vagas por dia e as entregas de cada janela. Tocando no dia: bloquear e reservar vaga. */
export default async function Calendario({ searchParams }: PageProps<"/agendamentos/calendario">) {
  const u = await exigirUsuario();
  if (u.papel === "empresa") redirect("/agendamentos");
  const sp = await searchParams;
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const mes = typeof sp.mes === "string" && /^\d{4}-\d{2}$/.test(sp.mes) ? sp.mes : hoje.slice(0, 7);
  const [ano, m] = mes.split("-").map(Number);
  const primeiro = `${mes}-01`;
  const ultimo = new Date(Date.UTC(ano, m, 0)).toISOString().slice(0, 10);
  const gere = await podeAnalisarAgendamento(u);
  const escolhido = gere && typeof sp.dia === "string" && sp.dia.startsWith(mes) && /^\d{4}-\d{2}-\d{2}$/.test(sp.dia) ? sp.dia : null;
  const [dias, entregas, fornecedores, volumes] = await Promise.all([
    agenda(primeiro, ultimo),
    sql<Entrega[]>`
      select id, codigo, empresa_nome, numero_nf, status, to_char(inicio, 'HH24:MI') as inicio, to_char(data, 'YYYY-MM-DD') as dia, janela_id
      from agendamentos where data between ${primeiro}::date and ${ultimo}::date and status in ('solicitado', 'ajustes', 'confirmado', 'recebido', 'nao_compareceu')
      order by data, inicio, id`,
    escolhido ? fornecedoresParaReserva() : Promise.resolve([]),
    volumesConfirmadosPorDia(primeiro, ultimo),
  ]);
  const outro = (n: number) => { const d = new Date(Date.UTC(ano, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
  const vazios = new Date(`${primeiro}T12:00:00Z`).getUTCDay();
  const diaEscolhido = escolhido ? dias.find((d) => d.data === escolhido) : undefined;

  return (
    <div className="space-y-4">
      <Voltar href="/agendamentos">Agendamentos</Voltar>
      <Cabecalho titulo={`Calendário de entregas · ${MESES[m - 1]} de ${ano}`} descricao={<>Entregas por dia. A vaga é por fornecedor (cada um entrega quantas NF quiser no seu horário): o número mostra os fornecedores do dia e o limite. Cores: amarelo a conferir, laranja ajustes pedidos, verde confirmada, azul recebida, vermelho não compareceu, <span className="rounded border border-dashed border-violet-400 bg-violet-50 px-1 text-violet-900">tracejado roxo</span> vaga reservada aguardando a NF. 📦 é o total de volumes (caixas) das NF já confirmadas no dia.{gere && <> <strong>Toque no dia</strong> para bloquear ou reservar uma vaga para um fornecedor.</>}</>}>
        <div className="flex gap-2">
          <Link href={`/agendamentos/calendario?mes=${outro(-1)}`} className="botao-sec">← Anterior</Link>
          <Link href="/agendamentos/calendario" className="botao-sec">Hoje</Link>
          <Link href={`/agendamentos/calendario?mes=${outro(1)}`} className="botao-sec">Próximo →</Link>
        </div>
      </Cabecalho>

      {diaEscolhido && <PainelDia d={diaEscolhido} entregas={entregas.filter((e) => e.dia === diaEscolhido.data)} mes={mes} hoje={hoje} fornecedores={fornecedores} vol={volumes.get(diaEscolhido.data)} />}

      <div className="cartao overflow-x-auto p-2">
        <div className="grid min-w-[760px] grid-cols-7 gap-1">
          {SEMANA.map((s) => <div key={s} className="px-2 py-1 text-center text-xs font-semibold uppercase text-slate-500">{s}</div>)}
          {Array.from({ length: vazios }).map((_, i) => <div key={`v${i}`} />)}
          {dias.map((d) => {
            const lista = entregas.filter((e) => e.dia === d.data);
            const reservas = d.reservas.filter((r) => !r.usada);
            const cap = d.janelas.filter((j) => !j.bloqueio).reduce((s, j) => s + j.capacidade, 0);
            const horariosBloq = d.janelas.filter((j) => j.bloqueio);
            const ocup = d.janelas.reduce((s, j) => s + j.ocupadas, 0);
            const vol = volumes.get(d.data);
            const classe = `block min-h-28 rounded-lg border p-1.5 ${d.data === escolhido ? "border-marinha ring-2 ring-marinha/40" : d.data === hoje ? "border-marinha ring-2 ring-marinha/20" : "border-slate-200"} ${d.bloqueio || !cap ? "bg-slate-50" : "bg-white"}`;
            const conteudo = (
              <>
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-bold text-slate-700">{Number(d.data.slice(8))}</span>
                  {d.bloqueio ? <span className="truncate text-[10px] font-semibold text-red-700" title={d.bloqueio}>{d.bloqueio}</span>
                    : cap ? <span className={`text-[10px] font-semibold ${ocup >= cap ? "text-red-700" : "text-slate-500"}`} title="Fornecedores com entrega (ou vaga reservada) no dia / limite de fornecedores">{ocup}/{cap} forn.</span> : null}
                </div>
                {vol && <p className="mt-0.5 truncate rounded bg-emerald-50 px-1 text-[11px] font-semibold text-emerald-800" title={`Confirmadas no dia: ${textoVolumes(vol)}`}>📦 {textoVolumes(vol, true)} · {vol.nfs} NF</p>}
                {!d.bloqueio && horariosBloq.length > 0 && <p className="mt-0.5 truncate text-[10px] font-semibold text-red-700" title={horariosBloq.map((j) => `${j.inicio}–${j.fim}: ${j.bloqueio}`).join("\n")}>Sem {horariosBloq.map((j) => periodo(j.inicio).toLowerCase()).join(" e ")}</p>}
                {d.exclusivoDe && <p className="mt-0.5 truncate text-[10px] font-semibold text-violet-800" title={`Dia exclusivo de ${d.exclusivoDe}`}>Exclusivo · {d.exclusivoDe}</p>}
                <ul className="mt-1 space-y-0.5">
                  {lista.map((e) => {
                    const t = `${e.inicio} ${e.empresa_nome.split(" ")[0]} · NF ${e.numero_nf}`;
                    const c = `block truncate rounded px-1 py-0.5 text-[11px] ${COR[e.status] ?? "bg-slate-100"}`;
                    return (
                      <li key={e.id} title={`${e.empresa_nome} · NF ${e.numero_nf} · ${e.codigo}`}>
                        {gere ? <span className={c}>{t}</span> : <Link href={`/agendamentos/${e.id}`} className={c}>{t}</Link>}
                      </li>
                    );
                  })}
                  {reservas.map((r) => (
                    <li key={`r${r.id}`} className={`truncate rounded px-1 py-0.5 text-[11px] ${RESERVA}`} title={`Vaga reservada para ${r.empresa_nome}, aguardando a NF`}>
                      Reserva: {r.empresa_nome.split(" ")[0]}
                    </li>
                  ))}
                </ul>
              </>
            );
            return gere
              ? <Link key={d.data} href={`/agendamentos/calendario?mes=${mes}&dia=${d.data}#dia`} className={`${classe} transition hover:border-marinha/60`} aria-label={`Abrir o dia ${br(d.data)}`}>{conteudo}</Link>
              : <div key={d.data} className={classe}>{conteudo}</div>;
          })}
        </div>
      </div>
    </div>
  );
}
