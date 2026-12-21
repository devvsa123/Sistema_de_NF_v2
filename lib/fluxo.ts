import "server-only";
import { unstable_cache } from "next/cache";
import { sql, type Tx } from "./db";
import { bloqueioArmazenagem } from "./estoque";
import type { Usuario } from "./auth";

export type Etapa = {
  id: number;
  nome: string;
  ordem: number;
  prazo_dias: number;
  permite_reprovar: boolean;
  emite_laudo: boolean;
  setor: string;
  emite_docs_recebimento: boolean;
  exige_arrecadacao: boolean;
  faz_armazenagem: boolean;
  entrada_sob_medida: boolean;
  edita_id_pa: boolean;
  altera_id_pa_sempre: boolean;
  ativo: boolean;
};

export type Acao = "avancar" | "retornar" | "reprovar" | "retirar" | "reabrir" | "arrecadar" | "armazenar";

export const NOME_STATUS_FINAL: Record<string, string> = {
  aguardando_entrega: "Aguardando entrega",
  finalizada: "Finalizada",
  reprovada: "Reprovada",
  retirada: "Retirada pelo fornecedor",
  arquivada: "Arquivada",
};

// Etapas e prazo de reprovada mudam raramente (só nas telas do administrador),
// mas eram relidos do banco em praticamente toda navegação. Cache curto de 60s;
// ao salvar no admin, a tag é invalidada na hora (updateTag em app/acoes/admin.ts).
const etapasAtivasEmCache = unstable_cache(
  async (): Promise<Etapa[]> => sql<Etapa[]>`select * from etapas where ativo order by ordem, id`,
  ["etapas-ativas"],
  { revalidate: 60, tags: ["etapas"] },
);

export async function etapasAtivas(db: Tx | typeof sql = sql): Promise<Etapa[]> {
  // dentro de transação (db próprio), lê direto: enxerga o que a própria transação gravou
  if (db !== sql) return db<Etapa[]>`select * from etapas where ativo order by ordem, id`;
  return etapasAtivasEmCache();
}

/** Setores na ordem do caminho, com as etapas de cada um. */
export function setoresDe(etapas: Etapa[]) {
  const mapa = new Map<string, Etapa[]>();
  for (const e of etapas) mapa.set(e.setor, [...(mapa.get(e.setor) ?? []), e]);
  return [...mapa.entries()].map(([nome, lista]) => ({ nome, etapas: lista }));
}

export async function setorReprovadas(): Promise<string> {
  const [r] = await sql`select valor from config where chave = 'setor_reprovadas'`;
  return (r?.valor as string) ?? "";
}

const prazoReprovadaEmCache = unstable_cache(
  async (): Promise<number> => {
    const [r] = await sql`select valor from config where chave = 'prazo_reprovada'`;
    return Number(r?.valor ?? 10);
  },
  ["prazo-reprovada"],
  { revalidate: 60, tags: ["config"] },
);

export async function prazoReprovada(): Promise<number> {
  return prazoReprovadaEmCache();
}

/** Etapas em que o usuário atua (admin atua em todas). */
export function etapasDoUsuario(u: Usuario, etapas: Etapa[]) {
  if (u.papel === "admin") return etapas;
  if (u.papel !== "interno") return [];
  return etapas.filter((e) => u.etapas.includes(e.id));
}

/** Quem pode informar/alterar o ID de PA: a etapa atual (Pré Recebimento, Contagem) ou o Controle, a qualquer momento. */
export function podeEditarIdPa(u: Usuario, etapas: Etapa[], nota: { status: string; etapa_id: number | null }) {
  if (u.papel !== "admin" && u.papel !== "interno") return false;
  const minhas = etapasDoUsuario(u, etapas);
  if (minhas.some((e) => e.altera_id_pa_sempre)) return true;
  return nota.status === "em_tramite" && minhas.some((e) => e.edita_id_pa && e.id === nota.etapa_id);
}

/** Grava o ID de PA e registra a mudança no histórico (quem, quando, de/para). */
export async function definirIdPa(db: Tx | typeof sql, u: Usuario, notaId: number, valor: string | null, origem?: string) {
  const novo = (valor ?? "").trim().slice(0, 30) || null;
  if (novo && !/^[A-Za-z0-9./-]+$/.test(novo)) throw new Error("O ID de PA deve ter apenas letras e números.");
  const [n] = await db`select id_pa from notas where id = ${notaId} for update`;
  if (!n) throw new Error("NF não encontrada.");
  const antes = (n.id_pa as string | null) ?? null;
  if (antes === novo) return false;
  await db`update notas set id_pa = ${novo} where id = ${notaId}`;
  const texto = !antes ? `ID de PA informado: ${novo}` : !novo ? `ID de PA removido (era ${antes})` : `ID de PA alterado: ${antes} → ${novo}`;
  await registrarEvento(db, { nota_id: notaId, tipo: "id_pa", usuario: u, texto: origem ? `${texto} (${origem})` : texto });
  return true;
}

export const podeArmazenar = (u: Usuario, etapas: Etapa[]) => etapasDoUsuario(u, etapas).some((e) => e.faz_armazenagem);
export const podeTratarReprovadas = (u: Usuario) => u.papel === "admin" || (u.papel === "interno" && u.trata_reprovadas);

type NotaMov = {
  id: number; numero: string; status: string; etapa_id: number | null; arrecadada_em: Date | null; armazenada_em: Date | null; id_pa?: string | null; exige_id_pa?: boolean };

export type Vizinhos = { anterior: Etapa | null; proxima: Etapa | null; atual: Etapa | null };

/** Uma casa para trás e uma para frente no caminho definido pelo administrador. */
export function vizinhos(etapas: Etapa[], etapaId: number | null): Vizinhos {
  const i = etapas.findIndex((e) => e.id === etapaId);
  if (i < 0) return { anterior: null, proxima: null, atual: null };
  return { anterior: etapas[i - 1] ?? null, proxima: etapas[i + 1] ?? null, atual: etapas[i] };
}

/** Ações que o usuário pode executar agora sobre a NF. */
export function acoesPermitidas(u: Usuario, nota: NotaMov, etapas: Etapa[]): Acao[] {
  if (u.papel !== "admin" && u.papel !== "interno") return [];
  const minhas = etapasDoUsuario(u, etapas);
  const naMinhaEtapa = minhas.some((e) => e.id === nota.etapa_id);
  const { anterior, atual } = vizinhos(etapas, nota.etapa_id);
  const acoes: Acao[] = [];
  if (nota.status === "em_tramite" && naMinhaEtapa && atual) {
    if (!atual.exige_arrecadacao || nota.arrecadada_em) acoes.push("avancar");
    if (atual.exige_arrecadacao && !nota.arrecadada_em) acoes.push("arrecadar");
    if (anterior) acoes.push("retornar");
    if (atual.permite_reprovar) acoes.push("reprovar");
  }
  if (nota.status === "reprovada" && (podeTratarReprovadas(u) || naMinhaEtapa)) acoes.push("retirar", "reabrir");
  if (nota.arrecadada_em && !nota.armazenada_em && podeArmazenar(u, etapas)) acoes.push("armazenar");
  return acoes;
}

export async function registrarEvento(
  db: Tx | typeof sql,
  e: {
    nota_id: number; tipo: string; movimento?: boolean; de_nome?: string | null; para_etapa_id?: number | null;
    para_status?: string | null; para_nome?: string | null; usuario?: Usuario | null; usuario_nome?: string | null;
    texto?: string | null; criado_em?: Date | null; marcados?: string | null;
    comentario?: boolean; // texto escrito por um usuário (comentário), e não mensagem automática do sistema
  },
): Promise<number> {
  const [r] = await db`insert into eventos (nota_id, tipo, movimento, de_nome, para_etapa_id, para_status, para_nome, usuario_id, usuario_nome, texto, criado_em, marcados, comentario)
           values (${e.nota_id}, ${e.tipo}, ${e.movimento ?? false}, ${e.de_nome ?? null}, ${e.para_etapa_id ?? null}, ${e.para_status ?? null},
                   ${e.para_nome ?? null}, ${e.usuario?.id ?? null}, ${e.usuario?.nome ?? e.usuario_nome ?? null}, ${e.texto?.trim() || null},
                   coalesce(${e.criado_em ?? null}::timestamptz, now()), ${e.marcados ?? null}, ${!!e.comentario && !!e.texto?.trim()}) returning id`;
  return r.id as number;
}

/** comentario: a observação foi digitada pela pessoa (aparece em Comentários); sem ela, é mensagem do sistema. */
export type OpcoesAcao = {
  obs?: string; visual?: string; laboratorial?: string; comentario?: boolean;
  /** etapa que a tela mostrava ao clicar: avançar/retornar/reprovar só valem se a NF ainda estiver nela (duplo clique/retry não pula etapa) */
  etapaEsperadaId?: number | null;
  /** reprovar: com o parecer reprovando só parte dos itens, separa esses itens e a NF segue como parcial (senão reprova a NF inteira) */
  separarReprovados?: boolean;
};

/** Executa uma ação de tramitação em uma NF, validando perfil e caminho dentro de uma transação. */
export async function executarAcao(u: Usuario, notaId: number, acao: Acao, op: OpcoesAcao = {}): Promise<void> {
  let finalizou = false;
  await sql.begin(async (tx) => {
    const [nota] = await tx<(NotaMov & { categoria: string })[]>`select id, numero, status, etapa_id, arrecadada_em, armazenada_em, id_pa, exige_id_pa, categoria from notas where id = ${notaId} for update`;
    // Mapa de devolução: mesmo caminho, sem exigência de documentos, ID de PA nem pacote final
    const mapa = nota?.categoria === "mapa";
    if (!nota) throw new Error("NF não encontrada.");
    // Duplo clique/retry/tela velha: a ação vale para a etapa que a tela mostrava.
    // Se a NF já saiu dela, recusa sem gerar evento — avançar de novo pularia uma etapa.
    if (["avancar", "retornar", "reprovar"].includes(acao)) {
      if (op.etapaEsperadaId == null)
        throw new Error(`NF ${nota.numero}: atualize a tela e tente de novo.`);
      if (nota.etapa_id !== op.etapaEsperadaId)
        throw new Error(`NF ${nota.numero}: esta NF já foi movimentada. Atualize a tela.`);
    }
    // Pendências marcadas pelo administrador geral: enquanto abertas, só ele tramita a NF.
    // A checagem roda dentro da transação, após o lock da NF, para uma pendência criada
    // no meio do caminho não passar despercebida (a conferência usa a mesma transação).
    if (u.papel !== "admin" && ["avancar", "retornar", "reprovar", "reabrir", "retirar"].includes(acao)) {
      const { bloqueioPorPrioridades } = await import("./prioridades");
      const b = await bloqueioPorPrioridades(u, nota, tx);
      if (b) throw new Error(b);
    }
    const etapas = await etapasAtivas(tx);
    if (!acoesPermitidas(u, nota, etapas).includes(acao)) {
      const { atual } = vizinhos(etapas, nota.etapa_id);
      if (acao === "avancar" && atual?.exige_arrecadacao && !nota.arrecadada_em)
        throw new Error(`NF ${nota.numero}: precisa ser arrecadada antes de avançar.`);
      throw new Error(`NF ${nota.numero}: ação não permitida para o seu perfil ou a NF já foi movimentada por outro usuário.`);
    }
    const { anterior, proxima, atual } = vizinhos(etapas, nota.etapa_id);
    // NF fora de uma etapa ativa (finalizada, importada da planilha antiga ou etapa removida): usa a situação
    const de = nota.status === "reprovada" ? "Reprovada" : atual?.nome ?? NOME_STATUS_FINAL[nota.status] ?? "—";
    const base = { nota_id: nota.id, usuario: u, de_nome: de, texto: op.obs, comentario: !!op.comentario };

    if (!mapa && acao === "avancar" && atual?.edita_id_pa && nota.exige_id_pa && !nota.id_pa)
      throw new Error(`NF ${nota.numero}: informe o ID de PA antes de enviar para a próxima etapa.`);
    if (acao === "avancar" && !mapa) {
      const { pendencias } = await import("./documentos");
      const { faltando } = await pendencias(tx, nota.id, nota.etapa_id);
      if (faltando.length)
        throw new Error(`NF ${nota.numero}: anexe ${faltando.map((t) => (t.exige_assinatura ? `${t.nome} (assinado)` : t.nome)).join(", ")} antes de enviar para a próxima etapa.`);
    }

    switch (acao) {
      case "avancar":
        if (proxima) {
          await tx`update notas set etapa_id = ${proxima.id}, etapa_desde = now() where id = ${nota.id}`;
          await registrarEvento(tx, { ...base, tipo: "avanco", movimento: true, para_etapa_id: proxima.id, para_status: "em_tramite", para_nome: proxima.nome });
        } else {
          // última etapa: só finaliza com o pacote final (documentos assinados + histórico) baixado e conferido
          const { bloqueioFinalizacao } = await import("./pacote");
          const bloqueio = mapa ? null : await bloqueioFinalizacao(tx, nota);
          if (bloqueio) throw new Error(bloqueio);
          await tx`update notas set status = 'finalizada', etapa_desde = now(), concluida_em = now() where id = ${nota.id}`;
          await registrarEvento(tx, { ...base, tipo: "finalizacao", movimento: true, para_status: "finalizada", para_nome: "Finalizada" });
          finalizou = true;
        }
        break;
      case "retornar":
        await tx`update notas set etapa_id = ${anterior!.id}, etapa_desde = now() where id = ${nota.id}`;
        await registrarEvento(tx, { ...base, tipo: "retorno", movimento: true, para_etapa_id: anterior!.id, para_status: "em_tramite", para_nome: anterior!.nome });
        break;
      case "reprovar": {
        if (!op.obs?.trim()) throw new Error("Informe o motivo da reprovação.");
        // parecer com só parte dos itens reprovada: separa os reprovados e a NF segue como parcial
        if (!mapa && op.separarReprovados) {
          const { reprovacaoParcialPendente, separarItensReprovados } = await import("./reprovacao-parcial");
          const parcial = await reprovacaoParcialPendente(tx, nota.id);
          if (parcial && (await separarItensReprovados(tx, u, nota.id, parcial.reprovados, { obs: op.obs, visual: op.visual, laboratorial: op.laboratorial }))) break;
        }
        await tx`update notas set status = 'reprovada', etapa_desde = now(), reprov_visual = ${op.visual || null}, reprov_laboratorial = ${op.laboratorial || null} where id = ${nota.id}`;
        const detalhe = [op.visual && `Perícia visual: ${op.visual}`, op.laboratorial && `Perícia laboratorial: ${op.laboratorial}`, op.obs].filter(Boolean).join(" · ");
        await registrarEvento(tx, { ...base, tipo: "reprovacao", movimento: true, para_etapa_id: nota.etapa_id, para_status: "reprovada", para_nome: "Reprovada", texto: detalhe });
        break;
      }
      case "retirar":
        await tx`update notas set status = 'retirada', etapa_desde = now(), concluida_em = now() where id = ${nota.id}`;
        await registrarEvento(tx, { ...base, tipo: "retirada", movimento: true, para_status: "retirada", para_nome: NOME_STATUS_FINAL.retirada });
        break;
      case "reabrir":
        await tx`update notas set status = 'em_tramite', etapa_desde = now(), reprov_visual = null, reprov_laboratorial = null where id = ${nota.id}`;
        await registrarEvento(tx, { ...base, tipo: "retorno", movimento: true, para_etapa_id: nota.etapa_id, para_status: "em_tramite", para_nome: atual?.nome ?? "—" });
        break;
      case "arrecadar":
        await tx`update notas set arrecadada_em = now() where id = ${nota.id}`;
        await registrarEvento(tx, { ...base, de_nome: null, tipo: "arrecadacao", texto: op.obs });
        break;
      case "armazenar": {
        // só armazena com todas as UZ alocadas no WMS (quando a exigência estiver ligada)
        const [n] = await tx`select numero, id_pa from notas where id = ${nota.id}`;
        const bloqueio = mapa ? null : await bloqueioArmazenagem(n as { numero: string; id_pa: string | null });
        if (bloqueio) throw new Error(bloqueio);
        await tx`update notas set armazenada_em = now() where id = ${nota.id}`;
        await registrarEvento(tx, { ...base, de_nome: null, tipo: "armazenagem", texto: op.obs });
        break;
      }
    }
  });
  // fora da transação: exclui os arquivos (já estão no pacote final baixado e conferido)
  if (finalizou) {
    const { excluirArquivosDaNota } = await import("./pacote");
    await excluirArquivosDaNota(u, notaId);
  }
}

/** Correção feita pelo administrador: coloca a NF em qualquer etapa ou situação. */
export async function ajustarComoAdmin(u: Usuario, notaId: number, destino: string, motivo: string) {
  if (u.papel !== "admin") throw new Error("Apenas o administrador pode fazer ajustes.");
  if (!motivo.trim()) throw new Error("Informe o motivo do ajuste.");
  await sql.begin(async (tx) => {
    const [nota] = await tx`select n.id, n.status, n.etapa_id, e.nome as etapa_nome from notas n left join etapas e on e.id = n.etapa_id where n.id = ${notaId} for update of n`;
    if (!nota) throw new Error("NF não encontrada.");
    const de = nota.status === "em_tramite" ? nota.etapa_nome : NOME_STATUS_FINAL[nota.status];
    if (destino.startsWith("etapa:")) {
      const [etapa] = await tx<Etapa[]>`select * from etapas where id = ${Number(destino.slice(6))} and ativo`;
      if (!etapa) throw new Error("Etapa inválida.");
      await tx`update notas set status = 'em_tramite', etapa_id = ${etapa.id}, etapa_desde = now(), concluida_em = null where id = ${notaId}`;
      await registrarEvento(tx, { nota_id: notaId, tipo: "ajuste", movimento: true, de_nome: de, para_etapa_id: etapa.id, para_status: "em_tramite", para_nome: etapa.nome, usuario: u, texto: motivo });
    } else if (["finalizada", "retirada", "arquivada"].includes(destino)) {
      await tx`update notas set status = ${destino}, etapa_desde = now(), concluida_em = now() where id = ${notaId}`;
      await registrarEvento(tx, { nota_id: notaId, tipo: "ajuste", movimento: true, de_nome: de, para_status: destino, para_nome: NOME_STATUS_FINAL[destino], usuario: u, texto: motivo });
    } else if (destino === "nao_recebida") {
      // recebimento confirmado por engano: a NF volta a "Aguardando entrega" e o agendamento volta a "Confirmado"
      if (nota.status !== "em_tramite") throw new Error("Só uma NF em trâmite pode voltar para “Aguardando entrega”.");
      const [ag] = await tx`select id, codigo, data from agendamentos where nota_id = ${notaId} and status = 'recebido' order by id desc limit 1`;
      await tx`update notas set status = 'aguardando_entrega', etapa_id = null, etapa_desde = now(), concluida_em = null,
                 previsao_entrega = ${ag?.data ?? null} where id = ${notaId}`;
      await registrarEvento(tx, { nota_id: notaId, tipo: "ajuste", movimento: true, de_nome: de, para_status: "aguardando_entrega", para_nome: "Aguardando entrega", usuario: u,
        texto: `Recebimento desfeito pelo administrador geral (material não recebido)${ag ? ` · agendamento ${ag.codigo} voltou para Confirmado` : ""}: ${motivo.trim()}` });
      if (ag) {
        await tx`update agendamentos set status = 'confirmado', recebido_em = null, recebido_por = null, atualizado_em = now() where id = ${ag.id}`;
        await tx`insert into agendamento_eventos (agendamento_id, usuario_nome, fornecedor, texto)
                 values (${ag.id}, ${u.nome}, false, ${`Recebimento desfeito pelo administrador geral (material não recebido): ${motivo.trim()}`})`;
      }
    } else throw new Error("Destino inválido.");
  });
}
