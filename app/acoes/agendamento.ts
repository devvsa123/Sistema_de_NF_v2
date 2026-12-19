"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirUsuario, type Usuario } from "@/lib/auth";
import { guardarParte, montarEnvio, TAMANHO_MAX } from "@/lib/documentos";
import {
  analisarAgendamento, bloquearDia, reverificarEtiquetas, verificarEtiquetasAgendamento, cancelarAgendamento, desbloquearDia, enviarAgendamento, enviarArquivoAgendamento, enviarMensagem, iniciarAgendamento, mensagensDoAgendamento, type MensagemChat,
  marcarNaoCompareceu, registrarChegada, reservarVaga, cancelarReserva, bloquearHorario, desbloquearHorario, definirSemLaudo, salvarConfigAgendamento, salvarJanelas, type TipoArquivo, darCiencia, excluirAgendamento
} from "@/lib/agendamento";
import type { Estado } from "@/components/FormAcao";
import type { ResultadoEtiquetas } from "@/lib/gs1";
import { enviarEmailTeste } from "@/lib/avisos-email";
import { excluirResposta, salvarResposta } from "@/lib/respostas";

const campo = (f: FormData, nome: string) => String(f.get(nome) ?? "").trim();
const msg = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível concluir.");
const num = (v: string) => { const n = Number(v.replace(",", ".")); return v && Number.isFinite(n) ? n : null; };

async function usuarioDoAgendamento() {
  const u = await exigirUsuario();
  if (u.papel === "consulta") throw new Error("Seu perfil só consulta os agendamentos.");
  return u;
}

/** Uma parte do arquivo (PDFs grandes vão em partes, abaixo do limite de cada requisição). */
export async function acaoParteAgendamento(f: FormData): Promise<{ erro?: string }> {
  try {
    const u = await usuarioDoAgendamento();
    const dados = f.get("dados");
    if (!(dados instanceof Blob)) return { erro: "Parte do arquivo não recebida." };
    await guardarParte(u, String(f.get("envio")), Number(f.get("parte")), new Uint8Array(await dados.arrayBuffer()));
    return {};
  } catch (e) {
    return { erro: msg(e) };
  }
}

type Envio = { envio: string; total: number; tamanho: number; nome: string };
async function juntar(u: Usuario, p: Envio) {
  if (!(p.tamanho > 0) || p.tamanho > TAMANHO_MAX) throw new Error(`O arquivo tem ${(p.tamanho / 1048576).toFixed(1)} MB; o limite é ${TAMANHO_MAX / 1048576} MB.`);
  return montarEnvio(u, String(p.envio), Number(p.total), Number(p.tamanho));
}

/** Passo 1: o PDF da NF cria o rascunho do agendamento. */
export async function acaoIniciarAgendamento(p: Envio): Promise<{ erro?: string; id?: number }> {
  try {
    const u = await usuarioDoAgendamento();
    const id = await iniciarAgendamento(u, String(p.nome), await juntar(u, p));
    revalidatePath("/agendamentos");
    return { id };
  } catch (e) {
    return { erro: msg(e) };
  }
}

export async function acaoArquivoAgendamento(p: Partial<Envio> & { id: number; tipo: TipoArquivo; leituras?: unknown; arquivos?: Envio[] }): Promise<{ erro?: string }> {
  try {
    const u = await usuarioDoAgendamento();
    const envios = (Array.isArray(p.arquivos) && p.arquivos.length ? p.arquivos : [p as Envio]).slice(0, 20);
    const arquivos: { nome: string; bytes: Uint8Array }[] = [];
    for (const e of envios) arquivos.push({ nome: String(e.nome), bytes: await juntar(u, e) });
    await enviarArquivoAgendamento(u, Number(p.id), p.tipo, arquivos, p.leituras);
    revalidatePath(`/agendamentos/${p.id}`);
    return {};
  } catch (e) {
    return { erro: msg(e) };
  }
}

/** Passo 2: dados da entrega e a janela; envia para a conferência do Depósito. */
export async function acaoEnviarAgendamento(_: Estado, f: FormData): Promise<Estado> {
  const id = Number(f.get("id"));
  try {
    const u = await usuarioDoAgendamento();
    const [data, janela] = campo(f, "janela").split("|");
    await enviarAgendamento(u, id, { oc: campo(f, "oc"), laudo_emissao: campo(f, "laudo_emissao"), volumes: num(campo(f, "volumes")), data, janela_id: Number(janela), termos: f.getAll("termo").map(String) });
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/agendamentos");
  redirect(`/agendamentos/${id}?enviado=1`);
}

export async function acaoMensagemAgendamento(_: Estado, f: FormData): Promise<Estado> {
  try {
    const u = await exigirUsuario();
    await enviarMensagem(u, Number(f.get("id")), campo(f, "mensagem"));
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/agendamentos");
  revalidatePath(`/agendamentos/${f.get("id")}`);
  return { ok: "Mensagem enviada." };
}

export async function acaoCancelarAgendamento(_: Estado, f: FormData): Promise<Estado> {
  try {
    const u = await usuarioDoAgendamento();
    await cancelarAgendamento(u, Number(f.get("id")), campo(f, "motivo"));
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/agendamentos");
  revalidatePath(`/agendamentos/${f.get("id")}`);
  return { ok: "Agendamento cancelado." };
}

export async function acaoAnalisarAgendamento(p: {
  id: number; decisao: "confirmar" | "ajustes" | "recusar"; nf_ok: boolean; laudo_ok: boolean; etiquetas_ok: boolean; motivo: string; janela: string;
}): Promise<{ erro?: string }> {
  try {
    const u = await usuarioDoAgendamento();
    const [data, janela] = String(p.janela || "").split("|");
    await analisarAgendamento(u, Number(p.id), { decisao: p.decisao, nf_ok: !!p.nf_ok, laudo_ok: !!p.laudo_ok, etiquetas_ok: !!p.etiquetas_ok, motivo: p.motivo, data, janela_id: Number(janela) || undefined });
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/agendamentos");
  revalidatePath(`/agendamentos/${p.id}`);
  revalidatePath("/");
  return {};
}

/** Pré-Recebimento: confirma a chegada das entregas selecionadas (cadastra as NF no Pré Recebimento). */
export async function acaoRegistrarChegadas(ids: number[]): Promise<{ feitas: { numero: string; notaId: number }[]; erros: string[] }> {
  const feitas: { numero: string; notaId: number }[] = [];
  const erros: string[] = [];
  let u: Usuario;
  try { u = await usuarioDoAgendamento(); } catch (e) { return { feitas, erros: [msg(e)] }; }
  for (const id of ids.slice(0, 50)) {
    try {
      const r = await registrarChegada(u, Number(id));
      feitas.push({ numero: r.numero, notaId: r.notaId });
      erros.push(...r.avisos.map((a) => `NF ${r.numero}: ${a}`));
    } catch (e) {
      erros.push(msg(e));
    }
  }
  revalidatePath("/");
  revalidatePath("/agendamentos");
  return { feitas, erros };
}

export async function acaoNaoCompareceu(id: number): Promise<{ erro?: string }> {
  try {
    const u = await usuarioDoAgendamento();
    await marcarNaoCompareceu(u, Number(id));
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/");
  revalidatePath("/agendamentos");
  revalidatePath(`/agendamentos/${id}`);
  return {};
}

// ------------------------------------------------------------------ configuração

export async function acaoSalvarCalendario(_: Estado, f: FormData): Promise<Estado> {
  try {
    const u = await exigirUsuario();
    const ids = f.getAll("jid").map(String);
    const linhas = ids.map((id, i) => ({
      id: id ? Number(id) : undefined,
      dia_semana: Number(f.getAll("dia")[i]), inicio: String(f.getAll("inicio")[i]), fim: String(f.getAll("fim")[i]),
      capacidade: Number(f.getAll("capacidade")[i]), ativo: f.getAll("ativo").map(String).includes(String(i)),
    })).filter((l) => l.id || (l.inicio && l.fim));
    await salvarJanelas(u, linhas);
    await salvarConfigAgendamento(u, { antecedencia: Number(campo(f, "antecedencia")), horizonte: Number(campo(f, "horizonte")), laudoMeses: Number(campo(f, "laudo_meses")) });
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/admin/agendamento");
  return { ok: "Calendário salvo." };
}

export async function acaoBloquearDia(_: Estado, f: FormData): Promise<Estado> {
  try { await bloquearDia(await exigirUsuario(), campo(f, "data"), campo(f, "motivo")); } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/admin/agendamento");
  revalidatePath("/agendamentos/calendario");
  return { ok: "Dia bloqueado." };
}

export async function acaoDesbloquearDia(_: Estado, f: FormData): Promise<Estado> {
  try { await desbloquearDia(await exigirUsuario(), campo(f, "data")); } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/admin/agendamento");
  revalidatePath("/agendamentos/calendario");
  return { ok: "Bloqueio removido." };
}

export async function acaoBloquearHorario(_: Estado, f: FormData): Promise<Estado> {
  let q;
  try { q = await bloquearHorario(await exigirUsuario(), campo(f, "data"), Number(campo(f, "janela")), campo(f, "motivo")); } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/agendamentos/calendario");
  return { ok: `Horário bloqueado: ${q}.` };
}

export async function acaoDesbloquearHorario(_: Estado, f: FormData): Promise<Estado> {
  try { await desbloquearHorario(await exigirUsuario(), campo(f, "data"), Number(campo(f, "janela"))); } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/agendamentos/calendario");
  return { ok: "Horário desbloqueado." };
}

export async function acaoReservarVaga(_: Estado, f: FormData): Promise<Estado> {
  let r;
  try {
    r = await reservarVaga(await exigirUsuario(), {
      data: campo(f, "data"), janelaId: Number(campo(f, "janela")), fornecedor: campo(f, "fornecedor"), nome: campo(f, "nome"),
      exclusivo: f.get("exclusivo") === "1", obs: campo(f, "obs"),
    });
  } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/agendamentos/calendario");
  return { ok: `Vaga reservada para ${r.nome} em ${r.quando}. O fornecedor vê a reserva ao entrar e escolhe esse horário ao enviar a NF.` };
}

export async function acaoCancelarReserva(_: Estado, f: FormData): Promise<Estado> {
  let nome;
  try { nome = await cancelarReserva(await exigirUsuario(), Number(campo(f, "id"))); } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/agendamentos/calendario");
  return { ok: `Reserva de ${nome} cancelada.` };
}

/** Chat do agendamento: mensagens atuais (a tela consulta de tempos em tempos). */
export async function acaoConversa(id: number): Promise<{ mensagens: MensagemChat[] }> {
  const u = await exigirUsuario();
  return { mensagens: (await mensagensDoAgendamento(u, Number(id))) ?? [] };
}

export async function acaoEnviarMensagemChat(id: number, texto: string): Promise<{ erro?: string; mensagens?: MensagemChat[] }> {
  try {
    const u = await exigirUsuario();
    await enviarMensagem(u, Number(id), String(texto ?? ""));
    revalidatePath("/agendamentos");
    return { mensagens: (await mensagensDoAgendamento(u, Number(id))) ?? [] };
  } catch (e) {
    return { erro: msg(e) };
  }
}

/** Depósito: ciência da mensagem do fornecedor que não precisa de resposta. */
export async function acaoCienciaAgendamento(id: number): Promise<{ erro?: string; em?: string; por?: string }> {
  try {
    const u = await exigirUsuario();
    await darCiencia(u, Number(id));
    revalidatePath("/", "layout");
    return { em: new Date().toISOString(), por: u.nome };
  } catch (e) {
    return { erro: msg(e) };
  }
}

/** Administrador geral: exclui o agendamento com o histórico e a conversa. */
export async function acaoExcluirAgendamento(_: Estado, f: FormData): Promise<Estado> {
  try {
    const u = await exigirUsuario();
    await excluirAgendamento(u, Number(f.get("id")));
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/", "layout");
  redirect(f.get("voltar") === "atendimento" ? "/agendamentos/atendimento" : "/agendamentos");
}

/** Fornecedor: a entrega não exige laudo laboratorial (ou volta a exigir). */
export async function acaoSemLaudo(id: number, semLaudo: boolean): Promise<{ erro?: string }> {
  try {
    const u = await usuarioDoAgendamento();
    await definirSemLaudo(u, Number(id), !!semLaudo);
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/agendamentos");
  revalidatePath(`/agendamentos/${id}`);
  return {};
}

/** Verificador das etiquetas GS1: o navegador lê os códigos do PDF e o servidor confere (antes do envio). */
export async function acaoVerificarEtiquetas(id: number, leituras: unknown, nomes?: string[]): Promise<{ erro?: string; resultado?: ResultadoEtiquetas }> {
  try {
    const u = await usuarioDoAgendamento();
    return { resultado: await verificarEtiquetasAgendamento(u, Number(id), leituras, Array.isArray(nomes) ? nomes.slice(0, 20).map(String) : undefined) };
  } catch (e) {
    return { erro: msg(e) };
  }
}

/** O Depósito verifica de novo as etiquetas já enviadas e guarda o resultado. */
export async function acaoReverificarEtiquetas(id: number, leituras: unknown): Promise<{ erro?: string; resultado?: ResultadoEtiquetas }> {
  try {
    const u = await usuarioDoAgendamento();
    const resultado = await reverificarEtiquetas(u, Number(id), leituras);
    revalidatePath(`/agendamentos/${id}`);
    return { resultado };
  } catch (e) {
    return { erro: msg(e) };
  }
}

/** Admin: envia o modelo do e-mail automático para um endereço (confere a configuração do Gmail). */
export async function acaoEmailTeste(_: Estado, f: FormData): Promise<Estado> {
  try {
    const u = await exigirUsuario();
    if (u.papel !== "admin") throw new Error("Só o administrador geral.");
    const n = await enviarEmailTeste(String(f.get("para") ?? ""), String(f.get("modelo") ?? "todos") as never);
    revalidatePath("/admin/agendamento");
    return { ok: `${n === 1 ? "E-mail de teste enviado" : `${n} e-mails de teste enviados`}. Confira a caixa de entrada (e o spam/lixo eletrônico).` };
  } catch (e) {
    return { erro: msg(e) };
  }
}

export async function acaoSalvarResposta(_: Estado, f: FormData): Promise<Estado> {
  try {
    await salvarResposta(await exigirUsuario(), { id: Number(campo(f, "id")) || null, titulo: campo(f, "titulo"), texto: String(f.get("texto") ?? ""),
      palavras: campo(f, "palavras"), ordem: num(campo(f, "ordem")), ativo: f.get("ativo") === "on" });
  } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/agendamentos/respostas");
  return { ok: "Resposta pronta salva." };
}

export async function acaoExcluirResposta(_: Estado, f: FormData): Promise<Estado> {
  try {
    await excluirResposta(await exigirUsuario(), Number(campo(f, "id")));
  } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/agendamentos/respostas");
  return { ok: "Resposta excluída." };
}
