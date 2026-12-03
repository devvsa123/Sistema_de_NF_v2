"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { atualizarItensDoComplemento, registrarEntregaDaFalta, vincularComoComplemento } from "@/lib/complemento";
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
  let r;
  try {
    const u = await exigirUsuario();
    r = await vincularComoComplemento(u, Number(f.get("id")), Number(f.get("original")));
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/", "layout");
  return { ok: `Registro marcado como entrega da falta. ${resumo(r)}` };
}

function resumo(r: { modo: string; aviso: string }) {
  const base = r.modo === "falta" ? "Os itens agora são só as quantidades que faltaram." : r.modo === "inteira" ? "Sem a falta no Check-list da NF original, vieram todos os itens dela: o TAV e o Check-list registram o que de fato chegou." : "";
  return [base, r.aviso].filter(Boolean).join(" ");
}

/** Página do complemento: traz os itens (e os dados da NF-e) da NF original. */
export async function acaoItensDoComplemento(_: Estado, f: FormData): Promise<Estado> {
  let r;
  try {
    const u = await exigirUsuario();
    r = await atualizarItensDoComplemento(u, Number(f.get("id")));
  } catch (e) {
    return { erro: msg(e) };
  }
  revalidatePath("/", "layout");
  return r.modo === "vazio" ? { erro: r.aviso } : { ok: `Itens trazidos da NF original. ${resumo(r)}` };
}
