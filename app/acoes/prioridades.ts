"use server";

import { revalidatePath } from "next/cache";
import { exigirUsuario } from "@/lib/auth";
import { cancelarPrioridade, criarPrioridades, type ItemPrioridade } from "@/lib/prioridades";

const msg = (e: unknown, padrao: string) => (e instanceof Error ? e.message : padrao);

export async function acaoCriarPrioridades(notaId: number, itens: ItemPrioridade[], observacao: string): Promise<{ erro?: string; criados?: number }> {
  const u = await exigirUsuario();
  let criados = 0;
  try { criados = await criarPrioridades(u, Number(notaId), Array.isArray(itens) ? itens : [], observacao); }
  catch (e) { return { erro: msg(e, "Não foi possível marcar as prioridades.") }; }
  revalidatePath("/"); revalidatePath(`/notas/${notaId}`);
  return { criados };
}

export async function acaoCancelarPrioridade(id: number): Promise<{ erro?: string }> {
  const u = await exigirUsuario();
  try {
    const notaId = await cancelarPrioridade(u, Number(id));
    revalidatePath("/"); if (notaId) revalidatePath(`/notas/${notaId}`);
  } catch (e) { return { erro: msg(e, "Não foi possível cancelar.") }; }
  return {};
}
