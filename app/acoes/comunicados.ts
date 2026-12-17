"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import type { Estado } from "@/components/FormAcao";
import { encerrarComunicado, notasDaEmpresa, novoComunicado, responderComunicado } from "@/lib/comunicados";
import { podeAnalisarAgendamento } from "@/lib/agendamento";

const msg = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível concluir.");
const campo = (f: FormData, k: string) => String(f.get(k) ?? "");

/** NF da empresa escolhida (para ligar a mensagem a uma NF). */
export async function acaoNotasDaEmpresa(cnpj: string) {
  const u = await exigirUsuario();
  if (!(await podeAnalisarAgendamento(u))) return [];
  return notasDaEmpresa(String(cnpj ?? ""));
}

export async function acaoNovoComunicado(_: Estado, f: FormData): Promise<Estado> {
  let r: { id: number; email: string };
  try {
    const u = await exigirUsuario();
    r = await novoComunicado(u, { cnpj: campo(f, "cnpj"), notaId: Number(f.get("nota_id")) || null, assunto: campo(f, "assunto"), texto: campo(f, "texto") });
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/comunicados?id=${r.id}&email=${r.email}`);
}

export async function acaoResponderComunicado(_: Estado, f: FormData): Promise<Estado> {
  const id = Number(f.get("id"));
  let r: { email: string | null };
  try {
    const u = await exigirUsuario();
    r = await responderComunicado(u, id, campo(f, "texto"));
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/comunicados?id=${id}${r.email ? `&email=${r.email}` : "&enviada=1"}`);
}

export async function acaoEncerrarComunicado(_: Estado, f: FormData): Promise<Estado> {
  const id = Number(f.get("id"));
  const encerrar = f.get("reabrir") !== "1";
  try {
    const u = await exigirUsuario();
    await encerrarComunicado(u, id, encerrar);
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/", "layout");
  redirect(encerrar ? "/comunicados?encerrada=1" : `/comunicados?id=${id}`);
}
