import "server-only";
import { after } from "next/server";
import { sql } from "./db";
import { emailConfigurado, emailValido, enviarEmail, separarEmails, urlFerramenta } from "./email";

/**
 * E-mails automáticos ao fornecedor sobre o agendamento de entrega (cópia do que ele vê no sino da ferramenta).
 * Nunca trazem quem do Depósito fez a ação. O envio roda depois da resposta (não atrasa a tela) e fica registrado
 * em emails_enviados. Destinatários: o e-mail de contato do agendamento e os e-mails dos usuários ativos da empresa.
 */

export type TipoAviso = "confirmado" | "data_alterada" | "ajustes" | "recusado" | "mensagem" | "reserva" | "recebido" | "nao_compareceu" | "cancelado" | "comunicado";

const SITUACAO: Record<string, string> = {
  rascunho: "Rascunho", solicitado: "Aguardando conferência", ajustes: "Ajustes pedidos", confirmado: "Confirmado", recebido: "Recebido",
  recusado: "Recusado", cancelado: "Cancelado", nao_compareceu: "Não compareceu",
};
const br = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const hora = (h: string | null | undefined) => (h ? String(h).slice(0, 5) : "");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type DadosEmail = {
  tipo: TipoAviso; empresa: string; codigo?: string; nf?: string; oc?: string | null; situacao?: string;
  quando?: string; motivo?: string | null; link: string; geradoEm: Date; assunto?: string;
};

/** Título e texto de cada aviso (o resto do e-mail é fixo). */
function conteudo(d: DadosEmail): { titulo: string; texto: string } {
  const q = d.quando ? `${d.quando}` : "";
  switch (d.tipo) {
    case "confirmado": return { titulo: "Entrega confirmada", texto: `A conferência prévia foi concluída e a sua entrega está confirmada para ${q}. Compareça no horário com a NF e o material acondicionado conforme o Manual de Embalagem e Acondicionamento (MAR 71000/522N).${d.motivo ? ` Observação do Depósito: ${d.motivo}` : ""}` };
    case "data_alterada": return { titulo: "Data da entrega alterada", texto: `O Depósito alterou a data da sua entrega para ${q}. Se não puder comparecer, avise pela conversa do agendamento.${d.motivo ? ` Observação do Depósito: ${d.motivo}` : ""}` };
    case "ajustes": return { titulo: "Ajustes necessários no agendamento", texto: `Na conferência prévia, o Depósito pediu ajustes: ${d.motivo ?? ""} Corrija na ferramenta e clique em “Reenviar para conferência”.` };
    case "recusado": return { titulo: "Agendamento recusado", texto: `O agendamento foi recusado. Motivo: ${d.motivo ?? "—"}` };
    case "mensagem": return { titulo: "Nova mensagem do Depósito", texto: "O Depósito enviou uma mensagem sobre o seu agendamento. Acesse a ferramenta para ler e responder." };
    case "reserva": return { titulo: "Vaga reservada para a sua entrega", texto: `Há uma vaga reservada para a sua empresa em ${q}. Acesse a ferramenta e faça o agendamento com os dados da NF para garantir a vaga.` };
    case "recebido": return { titulo: "Entrega recebida", texto: `A chegada do material foi registrada em ${q}. A NF segue agora para o trâmite de recebimento no Depósito.` };
    case "nao_compareceu": return { titulo: "Entrega não realizada", texto: `A entrega agendada para ${q} não foi realizada. Para entregar, faça um novo agendamento na ferramenta.` };
    case "comunicado": return { titulo: `Mensagem do Depósito${d.assunto ? `: ${d.assunto}` : ""}`, texto: d.motivo ?? "" };
    case "cancelado": return { titulo: "Agendamento cancelado pelo Depósito", texto: `O agendamento foi cancelado pelo Depósito.${d.motivo ? ` Motivo: ${d.motivo}` : ""} Em caso de dúvida, use a conversa do agendamento na ferramenta.` };
  }
}

/** Monta o e-mail (assunto, HTML e texto simples) no modelo padrão de aviso automático. */
export function montarEmail(d: DadosEmail) {
  const { titulo, texto } = conteudo(d);
  const comunicado = d.tipo === "comunicado";
  const assunto = comunicado ? `[DepFMRJ] Mensagem do Depósito${d.nf ? ` – NF ${d.nf}` : ""}${d.assunto ? ` – ${d.assunto}` : ""}`
    : `[DepFMRJ] ${titulo}${d.nf ? ` – NF ${d.nf}` : ""}${d.codigo ? ` – Agendamento ${d.codigo}` : ""}`;
  const origem = comunicado ? "a partir de uma mensagem do Depósito para a sua empresa" : "a partir de uma atualização no seu agendamento";
  const abertura = comunicado ? "O Depósito de Fardamento da Marinha no Rio de Janeiro (DepFMRJ) enviou uma mensagem para a sua empresa na Ferramenta de Gestão de Notas Fiscais:"
    : "Houve uma atualização no seu agendamento de entrega na Ferramenta de Gestão de Notas Fiscais do Depósito de Fardamento da Marinha no Rio de Janeiro (DepFMRJ):";
  const duvidas = comunicado ? "Se precisar responder, use o botão acima e responda pela própria mensagem, na ferramenta. Esta caixa de e-mail não é monitorada e as respostas enviadas para cá não serão lidas."
    : "Dúvidas sobre este agendamento devem ser tratadas pela conversa do próprio agendamento, na ferramenta. Esta caixa de e-mail não é monitorada e as respostas enviadas para cá não serão lidas.";
  const motivoRodape = comunicado ? "Você recebeu este e-mail porque a sua empresa é fornecedora do DepFMRJ e tem acesso à Ferramenta de Gestão de NF."
    : "Você recebeu este e-mail porque a sua empresa tem um agendamento de entrega na Ferramenta de Gestão de NF do DepFMRJ.";
  const quandoGerado = d.geradoEm.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  const linhas: [string, string][] = [
    ["Agendamento", d.codigo ?? ""], ["Nota fiscal", d.nf ?? ""], ["Ordem de Compra", d.oc ?? ""], ["Situação", d.situacao ?? ""], ["Data e horário", d.quando ?? ""],
  ].filter((l): l is [string, string] => !!l[1]);

  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e2e8f0">
<tr><td style="background:#0b2a4a;color:#ffffff;padding:16px 24px;font-size:16px;font-weight:bold">Ferramenta de Gestão de Notas Fiscais – DepFMRJ</td></tr>
<tr><td style="background:#fef3c7;color:#78350f;padding:12px 24px;font-size:13px;border-bottom:1px solid #fde68a">
<strong>⚠️ Este é um e-mail automático. Não responda a esta mensagem.</strong><br>Ele foi gerado pela Ferramenta de Gestão de Notas Fiscais do DepFMRJ, ${origem}.</td></tr>
<tr><td style="padding:24px;font-size:14px;line-height:1.55">
<p style="margin:0 0 12px">Prezado(a) fornecedor(a) <strong>${esc(d.empresa)}</strong>,</p>
<p style="margin:0 0 16px">${abertura}</p>
<p style="margin:0 0 6px;font-size:16px;font-weight:bold;color:#0b2a4a">${esc(titulo)}</p>
<p style="margin:0 0 16px;white-space:pre-line">${esc(texto)}</p>
${linhas.length ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:13px">
${linhas.map(([k, v]) => `<tr><td style="padding:6px 10px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;width:40%">${esc(k)}</td><td style="padding:6px 10px;border:1px solid #e2e8f0">${esc(v)}</td></tr>`).join("\n")}
</table>` : ""}
<p style="margin:0 0 20px"><a href="${esc(d.link)}" style="display:inline-block;background:#0b2a4a;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Abrir na ferramenta</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#475569">${esc(duvidas)}</p>
<p style="margin:0">Atenciosamente,<br><strong>Depósito de Fardamento da Marinha no Rio de Janeiro – DepFMRJ</strong><br>Ferramenta de Gestão de Notas Fiscais</p>
</td></tr>
<tr><td style="padding:12px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b">${esc(motivoRodape)} Mensagem gerada automaticamente em ${esc(quandoGerado)}. Não responda.</td></tr>
</table></td></tr></table></body></html>`;

  const textoSimples = [
    "*** ESTE É UM E-MAIL AUTOMÁTICO. NÃO RESPONDA A ESTA MENSAGEM. ***",
    `Ele foi gerado pela Ferramenta de Gestão de Notas Fiscais do DepFMRJ, ${origem}.`,
    "",
    `Prezado(a) fornecedor(a) ${d.empresa},`,
    "",
    abertura,
    "",
    titulo.toUpperCase(),
    texto,
    "",
    ...linhas.map(([k, v]) => `${k}: ${v}`),
    "",
    `Para ver os detalhes e responder, acesse a ferramenta: ${d.link}`,
    "",
    duvidas,
    "",
    "Atenciosamente,",
    "Depósito de Fardamento da Marinha no Rio de Janeiro – DepFMRJ",
    "Ferramenta de Gestão de Notas Fiscais",
    "",
    `Mensagem gerada automaticamente em ${quandoGerado}. Não responda.`,
  ].join("\n");
  return { assunto, html, texto: textoSimples };
}

async function destinatarios(cnpj: string, contato?: string | null) {
  const us = await sql<{ email: string | null }[]>`select email from usuarios where empresa_cnpj = ${cnpj} and papel = 'empresa' and ativo`;
  const todos = [contato, ...us.flatMap((x) => separarEmails(x.email))].filter(emailValido).map((e) => e!.trim().toLowerCase());
  return [...new Set(todos)].slice(0, 10);
}

async function registrar(r: { tipo: string; agendamentoId?: number | null; cnpj: string; para: string[]; assunto: string; situacao: string; erro?: string; dados?: DadosEmail }) {
  try {
    await sql`insert into emails_enviados (tipo, agendamento_id, empresa_cnpj, para, assunto, situacao, erro, dados)
              values (${r.tipo}, ${r.agendamentoId ?? null}, ${r.cnpj}, ${r.para.join(", ")}, ${r.assunto.slice(0, 300)}, ${r.situacao}, ${r.erro?.slice(0, 500) ?? null},
                      ${r.dados ? sql.json(JSON.parse(JSON.stringify(r.dados))) : null})`;
  } catch (e) {
    // o registro nunca pode sumir: sem os dados do reenvio, mas com a situação e o motivo
    console.error("Registro do e-mail com os dados falhou:", e);
    const erro = [r.erro, `registro: ${e instanceof Error ? e.message : String(e)}`].filter(Boolean).join(" | ");
    await sql`insert into emails_enviados (tipo, agendamento_id, empresa_cnpj, para, assunto, situacao, erro)
              values (${r.tipo}, ${r.agendamentoId ?? null}, ${r.cnpj}, ${r.para.join(", ")}, ${r.assunto.slice(0, 300)}, ${r.situacao}, ${erro.slice(0, 500)})`;
  }
}

async function despachar(cnpj: string, contato: string | null, dados: DadosEmail, agendamentoId: number | null): Promise<string> {
  const m = montarEmail(dados);
  const base = { tipo: dados.tipo, agendamentoId, cnpj, assunto: m.assunto, dados };
  if (!emailConfigurado()) { await registrar({ ...base, para: [], situacao: "desativado" }); return "desativado"; }
  const para = await destinatarios(cnpj, contato);
  if (!para.length) { await registrar({ ...base, para, situacao: "sem_destinatario" }); return "sem_destinatario"; }
  try {
    await enviarEmail({ para, ...m });
    await registrar({ ...base, para, situacao: "enviado" });
    return "enviado";
  } catch (e) {
    console.error("E-mail ao fornecedor não enviado:", e);
    await registrar({ ...base, para, situacao: "erro", erro: e instanceof Error ? e.message : String(e) });
    return "erro";
  }
}

/** Aviso que não chegou ao fornecedor (sem e-mail cadastrado ou erro) e ainda não foi reenviado. */
export type AvisoPendente = { id: number; tipo: string; assunto: string; situacao: string; criado_em: Date; agendamento_id: number | null; empresa_cnpj: string };
export const avisosNaoEntregues = (cnpj?: string) => sql<AvisoPendente[]>`
  select id, tipo, assunto, situacao, criado_em, agendamento_id, empresa_cnpj from emails_enviados
  where situacao in ('sem_destinatario', 'erro') and reenviado_em is null and tipo <> 'teste' and empresa_cnpj <> ''
    ${cnpj ? sql`and empresa_cnpj = ${cnpj}` : sql``}
  order by criado_em desc limit 500`;

/**
 * Reenvia avisos não entregues (ex.: o e-mail do fornecedor foi cadastrado depois). Monta o mesmo e-mail com os dados guardados
 * (registros antigos, sem os dados: com a situação atual do agendamento). Marca o original como reenviado.
 */
export async function reenviarAvisos(quem: string, ids: number[]) {
  if (!emailConfigurado()) throw new Error("O envio de e-mail não está configurado.");
  const linhas = await sql<{ id: number; tipo: TipoAviso; agendamento_id: number | null; empresa_cnpj: string; dados: (Omit<DadosEmail, "geradoEm"> & { geradoEm: string }) | null; criado_em: Date }[]>`
    select id, tipo, agendamento_id, empresa_cnpj, dados, criado_em from emails_enviados
    where id in ${sql(ids.slice(0, 200))} and situacao in ('sem_destinatario', 'erro') and reenviado_em is null and tipo <> 'teste'`;
  const r = { enviados: 0, semEmail: 0, erros: 0, ignorados: 0 };
  linhas.sort((a, b) => +a.criado_em - +b.criado_em);
  // vários avisos de "nova mensagem" do mesmo agendamento: basta reenviar o último
  const ultimaMsg = new Map<number, number>();
  for (const l of linhas) if (l.tipo === "mensagem" && l.agendamento_id) ultimaMsg.set(l.agendamento_id, l.id);
  for (const l of linhas) {
    if (l.tipo === "mensagem" && l.agendamento_id && ultimaMsg.get(l.agendamento_id) !== l.id) {
      await sql`update emails_enviados set reenviado_em = now(), reenviado_por = ${quem} where id = ${l.id}`;
      continue;
    }
    let dados: DadosEmail | null = l.dados ? { ...l.dados, geradoEm: new Date(l.dados.geradoEm) } : null;
    let contato: string | null = null;
    if (l.agendamento_id) {
      const [a] = await sql<{ codigo: string; empresa_nome: string; numero_nf: string; oc: string | null; status: string; data: string | null; inicio: string | null; fim: string | null; contato_email: string | null; motivo: string | null; recebido_em: Date | null }[]>`
        select codigo, empresa_nome, numero_nf, oc, status, to_char(data, 'YYYY-MM-DD') as data, inicio::text, fim::text, contato_email, motivo, recebido_em from agendamentos where id = ${l.agendamento_id}`;
      if (a) {
        contato = a.contato_email;
        dados ??= {
          tipo: l.tipo, empresa: a.empresa_nome, codigo: a.codigo, nf: a.numero_nf, oc: a.oc, situacao: SITUACAO[a.status] ?? a.status,
          quando: l.tipo === "recebido" ? (a.recebido_em ? new Date(a.recebido_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "")
            : a.data ? `${br(a.data)}${a.inicio ? `, das ${hora(a.inicio)} às ${hora(a.fim)}` : ""}` : "",
          motivo: ["ajustes", "recusado", "cancelado", "confirmado", "data_alterada"].includes(l.tipo) ? a.motivo : null,
          link: `${urlFerramenta()}/agendamentos/${l.agendamento_id}`, geradoEm: new Date(l.criado_em),
        };
      }
    }
    if (!dados) { r.ignorados++; continue; }
    const s = await despachar(l.empresa_cnpj, contato, dados, l.agendamento_id);
    if (s === "enviado") r.enviados++; else if (s === "sem_destinatario") r.semEmail++; else r.erros++;
    // o original sai da lista de pendentes quando o reenvio chega; sem e-mail ou com erro, o reenvio vira o novo pendente
    await sql`update emails_enviados set reenviado_em = now(), reenviado_por = ${quem} where id = ${l.id}`;
  }
  return r;
}

/** Roda depois da resposta (não atrasa a tela); fora de uma requisição, roda na hora. Falhas só ficam no registro. */
function emSegundoPlano(f: () => Promise<unknown>) {
  const seguro = () => f().catch((e) => console.error("Aviso por e-mail falhou:", e));
  try { after(seguro); } catch { void seguro(); }
}

/** Avisa o fornecedor por e-mail sobre o agendamento (o estado é lido do banco no momento do envio). */
export function avisarFornecedor(agendamentoId: number, tipo: TipoAviso, motivo?: string | null) {
  emSegundoPlano(async () => {
    try { await avisar(agendamentoId, tipo, motivo); } catch (e) {
      // falha antes do envio (ex.: banco): fica no registro como erro, para aparecer no Admin e poder ser reenviado
      console.error("Aviso por e-mail falhou:", e);
      const [a] = await sql<{ empresa_cnpj: string; codigo: string; numero_nf: string }[]>`select empresa_cnpj, codigo, numero_nf from agendamentos where id = ${agendamentoId}`.catch(() => []);
      await registrar({ tipo, agendamentoId, cnpj: a?.empresa_cnpj ?? "", para: [], assunto: `[DepFMRJ] ${tipo} – NF ${a?.numero_nf ?? "?"} – Agendamento ${a?.codigo ?? agendamentoId}`,
        situacao: "erro", erro: `Falha antes do envio: ${e instanceof Error ? e.message : String(e)}` });
    }
  });
}

async function avisar(agendamentoId: number, tipo: TipoAviso, motivo?: string | null) {
  {
    const [a] = await sql<{ codigo: string; empresa_cnpj: string; empresa_nome: string; numero_nf: string; oc: string | null; status: string; data: string | null; inicio: string | null; fim: string | null; contato_email: string | null; recebido_em: Date | null }[]>`
      select codigo, empresa_cnpj, empresa_nome, numero_nf, oc, status, to_char(data, 'YYYY-MM-DD') as data, inicio::text, fim::text, contato_email, recebido_em
      from agendamentos where id = ${agendamentoId}`;
    if (!a) return;
    // mensagens em sequência: no máximo um e-mail a cada 30 minutos por agendamento
    if (tipo === "mensagem") {
      const [r] = await sql`select 1 from emails_enviados where agendamento_id = ${agendamentoId} and tipo = 'mensagem' and situacao = 'enviado' and criado_em > now() - interval '30 minutes'`;
      if (r) return;
    }
    const quando = tipo === "recebido"
      ? (a.recebido_em ? new Date(a.recebido_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "")
      : a.data ? `${br(a.data)}${a.inicio ? `, das ${hora(a.inicio)} às ${hora(a.fim)}` : ""}` : "";
    await despachar(a.empresa_cnpj, a.contato_email, {
      tipo, empresa: a.empresa_nome, codigo: a.codigo, nf: a.numero_nf, oc: a.oc, situacao: SITUACAO[a.status] ?? a.status,
      quando, motivo: motivo ?? null, link: `${urlFerramenta()}/agendamentos/${agendamentoId}`, geradoEm: new Date(),
    }, agendamentoId);
  }
}

/** Mensagem do Depósito à empresa (aba Mensagens às empresas): envia na hora e devolve a situação, para a tela avisar se não há e-mail. */
export async function avisarComunicado(c: { id: number; cnpj: string; empresa: string; nf: string | null; assunto: string; texto: string }) {
  try {
    return await despachar(c.cnpj, null, {
      tipo: "comunicado", empresa: c.empresa, nf: c.nf ?? undefined, assunto: c.assunto, motivo: c.texto,
      link: `${urlFerramenta()}/comunicados?id=${c.id}`, geradoEm: new Date(),
    }, null);
  } catch (e) {
    console.error("E-mail da mensagem à empresa falhou:", e);
    return "erro";
  }
}

/** Vaga reservada pelo Depósito (ainda não há agendamento). */
export function avisarReserva(cnpj: string, empresa: string, data: string, inicio: string, fim: string) {
  emSegundoPlano(() => despachar(cnpj, null, {
    tipo: "reserva", empresa, quando: `${br(data)}, das ${hora(inicio)} às ${hora(fim)}`, link: `${urlFerramenta()}/agendamentos/novo`, geradoEm: new Date(),
  }, null));
}

const EXEMPLO: Record<TipoAviso, { situacao: string; motivo?: string }> = {
  confirmado: { situacao: "Confirmado" },
  data_alterada: { situacao: "Confirmado", motivo: "Remanejamento da doca de recebimento." },
  ajustes: { situacao: "Ajustes pedidos", motivo: "O lote das etiquetas das caixas está diferente do lote das etiquetas dos itens." },
  recusado: { situacao: "Recusado", motivo: "A NF não corresponde à Ordem de Compra informada." },
  mensagem: { situacao: "Aguardando conferência" },
  reserva: { situacao: "" },
  recebido: { situacao: "Recebido" },
  nao_compareceu: { situacao: "Não compareceu" },
  cancelado: { situacao: "Cancelado", motivo: "Entrega reagendada a pedido do fornecedor." },
  comunicado: { situacao: "", motivo: "Informamos que não haverá recebimento de material na sexta-feira, 18/12. As entregas agendadas para esse dia serão remarcadas." },
};
export const MODELOS_EMAIL: [TipoAviso, string][] = [
  ["confirmado", "Entrega confirmada"], ["data_alterada", "Data alterada"], ["ajustes", "Ajustes pedidos"], ["recusado", "Agendamento recusado"],
  ["mensagem", "Nova mensagem do Depósito"], ["reserva", "Vaga reservada"], ["recebido", "Entrega recebida"], ["nao_compareceu", "Não compareceu"], ["cancelado", "Cancelado pelo Depósito"], ["comunicado", "Mensagem do Depósito à empresa"],
];

/** E-mail de teste (Admin): envia um modelo (ou todos) com dados fictícios, para conferir a configuração e o visual. */
export async function enviarEmailTeste(para: string, modelo: TipoAviso | "todos" = "todos") {
  if (!emailValido(para)) throw new Error("Informe um e-mail válido.");
  const tipos = modelo === "todos" ? MODELOS_EMAIL.map(([t]) => t) : MODELOS_EMAIL.some(([t]) => t === modelo) ? [modelo] : [];
  if (!tipos.length) throw new Error("Escolha o modelo.");
  for (const tipo of tipos) {
    const ex = EXEMPLO[tipo];
    const m = montarEmail({
      tipo, empresa: "EMPRESA DE TESTE LTDA", codigo: tipo === "reserva" ? undefined : "TESTE01", nf: tipo === "reserva" ? undefined : "000123", oc: tipo === "reserva" ? null : "OC0000000",
      situacao: ex.situacao, quando: tipo === "recebido" ? "17/12/2026" : "17/12/2026, das 08:00 às 11:00", motivo: ex.motivo ?? null, link: urlFerramenta(), geradoEm: new Date(),
    });
    const assunto = `[TESTE] ${m.assunto}`;
    await enviarEmail({ para: [para.trim()], ...m, assunto });
    await registrar({ tipo: "teste", cnpj: "", para: [para.trim()], assunto, situacao: "enviado" });
  }
  return tipos.length;
}

export const ultimosEmails = () => sql<{ id: number; tipo: string; para: string; assunto: string; situacao: string; erro: string | null; criado_em: Date; reenviado_em: Date | null; reenviado_por: string | null; empresa_cnpj: string }[]>`
  select id, tipo, para, assunto, situacao, erro, criado_em, reenviado_em, reenviado_por, empresa_cnpj from emails_enviados order by criado_em desc limit 30`;
