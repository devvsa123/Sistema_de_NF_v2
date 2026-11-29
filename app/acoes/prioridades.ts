"use server";

import { revalidatePath } from "next/cache";
import { exigirUsuario } from "@/lib/auth";
import { cancelarPrioridade, criarPrioridade } from "@/lib/prioridades";

const msg = (e: unknown, padrao: string) => (e instanceof Error ? e.message : padrao);

export async function acaoCriarPrioridade(d: { notaId: number; tipo: "documento" | "assinatura"; etapaId: number; tipoDocumentoId?: number; chave?: string; observacao?: string }): Promise<{ erro?: string }> {
  const u = await exigirUsuario();
  try { await criarPrioridade(u, { ...d, notaId: Number(d.notaId), etapaId: Number(d.etapaId) }); }
  catch (e) { return { erro: msg(e, "Não foi possível marcar a prioridade.") }; }
  revalidatePath("/"); revalidatePath(`/notas/${d.notaId}`);
  return {};
}

export async function acaoCancelarPrioridade(id: number): Promise<{ erro?: string }> {
  const u = await exigirUsuario();
  try {
    const notaId = await cancelarPrioridade(u, Number(id));
    revalidatePath("/"); if (notaId) revalidatePath(`/notas/${notaId}`);
  } catch (e) { return { erro: msg(e, "Não foi possível cancelar.") }; }
  return {};
}
