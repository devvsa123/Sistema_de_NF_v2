import { exigirGestorUsuarios } from "@/lib/auth";
import { emailsDosFornecedores } from "@/lib/emails-fornecedores";
import { cnpj } from "@/lib/format";

const SITUACAO = { cadastrado: "Com e-mail no cadastro", so_agendamento: "Só no agendamento", sem_email: "Sem e-mail" };

/** Planilha (CSV, separada por ponto e vírgula, abre no Excel) com os e-mails dos fornecedores. */
export async function GET(req: Request) {
  await exigirGestorUsuarios();
  const inativos = new URL(req.url).searchParams.get("inativos") === "1";
  const lista = (await emailsDosFornecedores()).filter((f) => inativos || f.ativo);
  const cel = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const linhas = [
    ["Fornecedor", "CNPJ", "Situação", "E-mail no cadastro", "E-mail informado no agendamento", "Telefone", "Agendamentos", "Ativo", "Já entrou na ferramenta"],
    ...lista.map((f) => [f.nome, cnpj(f.cnpj), SITUACAO[f.situacao], f.cadastro.join(", "), f.agendamento.join(", "), f.telefone ?? "", f.agendamentos, f.ativo ? "sim" : "não", f.acessou ? "sim" : "não"]),
  ];
  const csv = "﻿" + linhas.map((l) => l.map(cel).join(";")).join("\r\n");
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="emails-fornecedores.csv"`, "cache-control": "no-store" },
  });
}
