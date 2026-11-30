"use server";

import { revalidatePath } from "next/cache";
import { exigirUsuario } from "@/lib/auth";
import { aprovarSolicitacao, recusarSolicitacao, solicitarCadastro } from "@/lib/fornecedores";
import type { Estado } from "@/components/FormAcao";

const campo = (f: FormData, nome: string) => String(f.get(nome) ?? "");
const msg = (e: unknown) => (e instanceof Error ? e.message : "Não foi possível concluir.");

/** Página pública: o fornecedor pede o acesso. */
export async function acaoSolicitarCadastro(_: Estado, f: FormData): Promise<Estado> {
  if (campo(f, "site")) return { ok: "Solicitação enviada." }; // campo-isca contra robôs
  try {
    await solicitarCadastro({
      cnpj: campo(f, "cnpj"), razao_social: campo(f, "razao_social"), responsavel: campo(f, "responsavel"),
      email: campo(f, "email"), telefone: campo(f, "telefone"), senha: campo(f, "senha"), confirmar: campo(f, "confirmar"),
    });
  } catch (e) {
    return { erro: msg(e) };
  }
  return { ok: "Solicitação enviada! O Depósito vai conferir os dados e liberar o acesso. Depois, entre com o CNPJ e a senha que você criou." };
}

export async function acaoAprovarSolicitacao(_: Estado, f: FormData): Promise<Estado> {
  const u = await exigirUsuario();
  try { await aprovarSolicitacao(u, Number(f.get("id"))); } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/admin/usuarios");
  return { ok: "Acesso liberado: o fornecedor já pode entrar com o CNPJ e a senha que cadastrou." };
}

export async function acaoRecusarSolicitacao(_: Estado, f: FormData): Promise<Estado> {
  const u = await exigirUsuario();
  try { await recusarSolicitacao(u, Number(f.get("id")), campo(f, "motivo")); } catch (e) { return { erro: msg(e) }; }
  revalidatePath("/admin/usuarios");
  return { ok: "Solicitação recusada." };
}
