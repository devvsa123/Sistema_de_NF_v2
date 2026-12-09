"use server";

import { revalidatePath } from "next/cache";
import { exigirUsuario } from "@/lib/auth";
import { obterNota } from "@/lib/notas";
import { acertarCertificado, podeAcertarCertificado, situacaoCertificado } from "@/lib/certificado";

const msg = (e: unknown) => (e instanceof Error ? e.message : "Erro inesperado.");

async function permitido(notaId: number) {
  const u = await exigirUsuario();
  if (!(await podeAcertarCertificado(u))) throw new Error("Só o Controle e o administrador geral acertam o certificado da NF.");
  if (!(await obterNota(u, notaId))) throw new Error("NF não encontrada.");
  return u;
}

export async function acaoSituacaoCertificado(notaId: number) {
  try {
    await permitido(Number(notaId));
    return await situacaoCertificado(Number(notaId));
  } catch (e) {
    return { erro: msg(e) };
  }
}

export async function acaoAcertarCertificado(notaId: number, tipo: string, motivo: string): Promise<{ ok?: string; erro?: string }> {
  try {
    const u = await permitido(Number(notaId));
    const r = await acertarCertificado(u, Number(notaId), tipo === "servico" ? "servico" : "material", String(motivo ?? ""));
    revalidatePath(`/notas/${notaId}`);
    revalidatePath("/");
    return { ok: `PDF da NF refeito com o ${r.para}.${r.perdidas.length ? ` Peça de novo as assinaturas: ${r.perdidas.join(", ")}.` : ""}` };
  } catch (e) {
    return { erro: msg(e) };
  }
}
