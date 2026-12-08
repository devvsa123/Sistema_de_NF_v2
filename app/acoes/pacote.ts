"use server";

import { revalidatePath } from "next/cache";
import { exigirUsuario } from "@/lib/auth";
import { etapasAtivas, etapasDoUsuario, vizinhos } from "@/lib/fluxo";
import { obterNota } from "@/lib/notas";
import { confirmarPacote, desfazerDispensa, dispensarObrigacoes, dispensarPendencias, verificarPacote } from "@/lib/pacote";

const msg = (e: unknown) => (e instanceof Error ? e.message : "Erro inesperado.");

/** Quem trabalha na última etapa (Controle — Finalização) com a NF nela, ou o administrador geral. */
async function permitido(id: number) {
  const u = await exigirUsuario();
  const nota = await obterNota(u, id);
  if (!nota) throw new Error("NF não encontrada.");
  const etapas = await etapasAtivas();
  const { atual, proxima } = vizinhos(etapas, nota.etapa_id);
  if (nota.status !== "em_tramite" || !atual || proxima) throw new Error("O pacote final é feito quando a NF está na última etapa do trâmite.");
  if (u.papel !== "admin" && !etapasDoUsuario(u, etapas).some((e) => e.id === atual.id)) throw new Error(`Somente quem atua em ${atual.nome} faz o pacote final.`);
  return u;
}

export async function acaoVerificarPacote(notaId: number) {
  try {
    await permitido(Number(notaId));
    return await verificarPacote(Number(notaId));
  } catch (e) {
    return { erro: msg(e) };
  }
}

export async function acaoConfirmarPacote(notaId: number, recebidos: { id: number; sha256: string }[], historicoSha: string) {
  try {
    const u = await permitido(Number(notaId));
    const lista = (Array.isArray(recebidos) ? recebidos : []).slice(0, 500).map((r) => ({ id: Number(r.id), sha256: String(r.sha256).toLowerCase() }));
    await confirmarPacote(u, Number(notaId), lista, String(historicoSha ?? ""));
    revalidatePath(`/notas/${notaId}`);
    return { ok: true };
  } catch (e) {
    return { erro: msg(e) };
  }
}

/** Administrador geral: dispensa pendências do pacote final, com o motivo (fica no histórico). */
export async function acaoDispensarPendencias(notaId: number, textos: string[], motivo: string) {
  try {
    const u = await permitido(Number(notaId));
    await dispensarPendencias(u, Number(notaId), (Array.isArray(textos) ? textos : []).slice(0, 50).map(String), String(motivo ?? ""));
    revalidatePath(`/notas/${notaId}`);
    return await verificarPacote(Number(notaId));
  } catch (e) {
    return { erro: msg(e) };
  }
}

export async function acaoDesfazerDispensa(notaId: number, dispensaId: number) {
  try {
    const u = await permitido(Number(notaId));
    await desfazerDispensa(u, Number(notaId), Number(dispensaId));
    revalidatePath(`/notas/${notaId}`);
    return await verificarPacote(Number(notaId));
  } catch (e) {
    return { erro: msg(e) };
  }
}

// ---------- durante o trâmite (check-list da NF): administrador geral retira a obrigatoriedade de documentos e assinaturas

export async function acaoDispensarObrigacoes(notaId: number, textos: string[], motivo: string): Promise<{ ok?: string; erro?: string }> {
  try {
    const u = await exigirUsuario(); // a regra (só o administrador geral) está em lib/pacote
    const n = await dispensarObrigacoes(u, Number(notaId), (Array.isArray(textos) ? textos : []).slice(0, 50).map(String), String(motivo ?? ""));
    revalidatePath(`/notas/${notaId}`);
    revalidatePath("/");
    return { ok: n > 1 ? `${n} itens deixaram de ser obrigatórios nesta NF.` : "O item deixou de ser obrigatório nesta NF." };
  } catch (e) {
    return { erro: msg(e) };
  }
}

export async function acaoDesfazerObrigacao(notaId: number, dispensaId: number): Promise<{ ok?: string; erro?: string }> {
  try {
    const u = await exigirUsuario(); // a regra (só o administrador geral) está em lib/pacote
    await desfazerDispensa(u, Number(notaId), Number(dispensaId));
    revalidatePath(`/notas/${notaId}`);
    revalidatePath("/");
    return { ok: "Dispensa desfeita: o item volta a ser obrigatório." };
  } catch (e) {
    return { erro: msg(e) };
  }
}
