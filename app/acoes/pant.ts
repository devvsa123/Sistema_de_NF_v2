"use server";

import { revalidatePath } from "next/cache";
import { exigirUsuario } from "@/lib/auth";
import { ajustarPant } from "@/lib/pant";
import type { Estado } from "@/components/FormAcao";

const campo = (f: FormData, n: string) => String(f.get(n) ?? "").trim();

/** Inclui, retira ou desfaz o ajuste de uma NF na lista de PANT do Relatório Mensal. */
export async function acaoAjustarPant(_: Estado, f: FormData): Promise<Estado> {
  try {
    const u = await exigirUsuario();
    const acao = campo(f, "acao") as "incluir" | "retirar" | "desfazer";
    if (!["incluir", "retirar", "desfazer"].includes(acao)) return { erro: "Ação inválida." };
    const numero = await ajustarPant(u, { acao, numero: campo(f, "numero"), notaId: Number(f.get("nota_id")) || undefined, mes: campo(f, "mes"), observacao: campo(f, "observacao") });
    revalidatePath("/relatorios");
    return { ok: acao === "incluir" ? `NF ${numero} incluída na lista de PANT.` : acao === "retirar" ? `NF ${numero} retirada da lista de PANT.` : `Ajuste da NF ${numero} desfeito.` };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : "Erro inesperado." };
  }
}
