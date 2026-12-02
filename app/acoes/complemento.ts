"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { registrarEntregaDaFalta, vincularComoComplemento } from "@/lib/complemento";
import type { Estado } from "@/components/FormAcao";

const msg = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível concluir.");

/** Registra a entrega da falta de uma NF Parcial: novo trâmite vinculado, só com o que faltava. */
export async function acaoEntregaFalta(_: Estado, f: FormData): Promise<Estado> {
  let id = 0;
  try {
    const u = await exigirUsuario();
    id = (await registrarEntregaDaFalta(u, Number(f.get("id")), String(f.get("obs") ?? ""))).id;
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/notas/${id}`);
}

export async function acaoVincularComplemento(_: Estado, f: FormData): Promise<Estado> {
  try {
    const u = await exigirUsuario();
    await vincularComoComplemento(u, Number(f.get("id")), Number(f.get("original")));
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/", "layout");
  return { ok: "Registro marcado como entrega da falta." };
}
