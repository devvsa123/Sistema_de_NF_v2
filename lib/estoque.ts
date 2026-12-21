import "server-only";
import { cache } from "react";
import { readSheet } from "read-excel-file/node";
import { sql } from "./db";
import type { Usuario } from "./auth";
import { caixas, chavesAprendizado, correlacionar, indexar, lerGrade, semGrade, type Confianca, type ItemEstoque } from "./correlacao";
import type { ItemNF } from "./nfe";

// ------------------------------------------------------------------ configuração

export type ConfigWms = {
  repo: string; branch: string; planilhaEstoque: string; planilhaUz: string; locVirtual: string; exigirUz: boolean; tokenConfigurado: boolean;
};

export async function configWms(): Promise<ConfigWms> {
  const linhas = await sql`select chave, valor from config where chave in ('planilhas_repo','planilhas_branch','planilha_estoque','planilha_uz','loc_virtual','exigir_uz_alocadas')`;
  const c = Object.fromEntries(linhas.map((l) => [l.chave, l.valor as string]));
  return {
    repo: c.planilhas_repo || "DepfmrjAbastecimento/planilhas", branch: c.planilhas_branch || "main",
    planilhaEstoque: c.planilha_estoque || "dados_wms/controle-estoque.xlsx", planilhaUz: c.planilha_uz || "",
    locVirtual: (c.loc_virtual || "REC").toUpperCase(), exigirUz: c.exigir_uz_alocadas === "sim",
    tokenConfigurado: !!process.env.PLANILHAS_GITHUB_TOKEN,
  };
}

export async function salvarConfigWms(c: Partial<Record<"planilhas_repo" | "planilhas_branch" | "planilha_estoque" | "planilha_uz" | "loc_virtual" | "exigir_uz_alocadas", string>>) {
  for (const [chave, valor] of Object.entries(c)) {
    if (valor === undefined) continue;
    await sql`insert into config (chave, valor) values (${chave}, ${valor}) on conflict (chave) do update set valor = excluded.valor`;
  }
}

/** Tetos da planilha do estoque: acima disso é engano ou abuso, e o catálogo atual é mantido. */
const TAMANHO_MAX_PLANILHA = 20 * 1024 * 1024;
const LINHAS_MAX_PLANILHA = 200_000;

/** Baixa um arquivo do repositório de planilhas do RPA (privado: usa o token PLANILHAS_GITHUB_TOKEN). */
export async function baixarDoGithub(caminho: string): Promise<Uint8Array> {
  const c = await configWms();
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw new Error("Repositório inválido na configuração.");
  const url = `https://api.github.com/repos/${c.repo}/contents/${caminho.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(c.branch)}`;
  const token = process.env.PLANILHAS_GITHUB_TOKEN;
  const resp = await fetch(url, {
    headers: { Accept: "application/vnd.github.raw", "User-Agent": "tramitacao-nf", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });
  if (resp.status === 404) throw new Error(`Arquivo "${caminho}" não encontrado em ${c.repo} (${c.branch})${token ? "" : " — o repositório é privado e o token de acesso não está configurado"}.`);
  if (resp.status === 401 || resp.status === 403) throw new Error("O GitHub recusou o acesso. Confira o token PLANILHAS_GITHUB_TOKEN na Vercel.");
  if (!resp.ok) throw new Error(`Falha ao baixar do GitHub (HTTP ${resp.status}).`);
  const declarado = Number(resp.headers.get("content-length") ?? 0);
  if (declarado > TAMANHO_MAX_PLANILHA) throw new Error("A planilha do estoque passou de 20 MB; o catálogo atual foi mantido.");
  const bytes = new Uint8Array(await resp.arrayBuffer());
  if (bytes.byteLength > TAMANHO_MAX_PLANILHA) throw new Error("A planilha do estoque passou de 20 MB; o catálogo atual foi mantido.");
  return bytes;
}

// ------------------------------------------------------------------ catálogo do estoque

const cabecalho = (linha: unknown[]) => linha.map((c) => String(c ?? "").trim().toUpperCase());

/** Importa o controle-estoque.xlsx: um registro por PI, com descrição e CXP (padrão de caixa). */
export async function importarEstoque(arquivo: Uint8Array, origem: string) {
  if (arquivo.byteLength > TAMANHO_MAX_PLANILHA) throw new Error("A planilha do estoque passou de 20 MB; o catálogo atual foi mantido.");
  let linhas: unknown[][];
  try {
    linhas = (await readSheet(Buffer.from(arquivo))) as unknown[][];
  } catch {
    throw new Error("Não foi possível ler a planilha (.xlsx).");
  }
  if (linhas.length > LINHAS_MAX_PLANILHA) throw new Error("A planilha do estoque tem linhas demais; o catálogo atual foi mantido.");
  const cab = cabecalho(linhas[0] ?? []);
  const iPi = cab.indexOf("PI"), iDesc = cab.indexOf("DESCRICAO"), iCxp = cab.indexOf("CXP");
  if (iPi < 0 || iDesc < 0 || iCxp < 0) throw new Error("A planilha precisa ter as colunas PI, DESCRICAO e CXP na primeira linha.");
  const itens = new Map<string, ItemEstoque>();
  for (const l of linhas.slice(1)) {
    const pi = String(l[iPi] ?? "").trim().toUpperCase();
    if (!pi || itens.has(pi)) continue;
    const cxp = Number(String(l[iCxp] ?? "").replace(",", "."));
    itens.set(pi, { pi, descricao: String(l[iDesc] ?? "").replace(/\s+/g, " ").trim(), cxp: Number.isFinite(cxp) && cxp > 0 ? Math.round(cxp) : null });
  }
  if (itens.size < 10) throw new Error("A planilha parece vazia ou incompleta; o catálogo atual foi mantido.");
  const lista = [...itens.values()];
  await sql.begin(async (tx) => {
    await tx`delete from estoque_itens`;
    await tx`delete from nota_caixas`; // CXP pode ter mudado: as caixas das NF são recalculadas
    for (let i = 0; i < lista.length; i += 1000) await tx`insert into estoque_itens ${tx(lista.slice(i, i + 1000), "pi", "descricao", "cxp")}`;
    await tx`insert into config (chave, valor) values ('estoque_sincronizado', ${JSON.stringify({ em: new Date().toISOString(), origem, linhas: linhas.length - 1, itens: lista.length, semCxp: lista.filter((x) => !x.cxp).length })})
             on conflict (chave) do update set valor = excluded.valor`;
  });
  return { linhas: linhas.length - 1, itens: lista.length };
}

/**
 * Catálogo usado pelo sistema: a planilha do WMS mais os itens cadastrados à mão. O cadastro manual vale quando a planilha
 * não traz o PI (ex.: item com saldo zerado) ou o traz sem CXP; se a planilha trouxer o PI com CXP, vale a planilha.
 */
const CATALOGO = () => sql`(
  select e.pi, e.descricao, e.cxp, false as manual from estoque_itens e
  where e.cxp is not null or not exists (select 1 from estoque_itens_manuais m where m.pi = e.pi)
  union all
  select m.pi, m.descricao, m.cxp, true as manual from estoque_itens_manuais m
  where not exists (select 1 from estoque_itens e where e.pi = m.pi and e.cxp is not null))`;

export type ItemManual = { pi: string; descricao: string; cxp: number; criado_por: string | null; atualizado_em: Date; na_planilha: boolean };

export async function itensManuais() {
  return sql<ItemManual[]>`select m.pi, m.descricao, m.cxp, m.criado_por, m.atualizado_em,
      exists (select 1 from estoque_itens e where e.pi = m.pi and e.cxp is not null) as na_planilha
    from estoque_itens_manuais m order by m.atualizado_em desc`;
}

/** Cadastra (ou corrige) um PI com a caixa-padrão, à mão. */
export async function cadastrarItemManual(u: Usuario, d: { pi: string; descricao: string; cxp: number }) {
  if (u.papel !== "admin" && u.papel !== "interno") throw new Error("Seu perfil não cadastra itens do estoque.");
  const pi = d.pi.trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[0-9A-Z.\-]{3,20}$/.test(pi)) throw new Error("Informe o PI (só números, letras, ponto ou hífen).");
  const descricao = d.descricao.replace(/\s+/g, " ").trim().slice(0, 300);
  if (descricao.length < 3) throw new Error("Informe a descrição do item.");
  const cxp = Math.round(Number(d.cxp));
  if (!(cxp > 0 && cxp <= 100000)) throw new Error("Informe a quantidade da caixa-padrão (CXP): quantas unidades vão em cada caixa.");
  const [e] = await sql`select cxp from estoque_itens where pi = ${pi} and cxp is not null`;
  if (e) throw new Error(`O PI ${pi} já está na planilha do estoque com CXP ${e.cxp}. Não é preciso cadastrar à mão.`);
  await sql`insert into estoque_itens_manuais (pi, descricao, cxp, criado_por) values (${pi}, ${descricao}, ${cxp}, ${u.nome})
            on conflict (pi) do update set descricao = excluded.descricao, cxp = excluded.cxp, criado_por = excluded.criado_por, atualizado_em = now()`;
  await sql`delete from nota_caixas`; // as caixas das NF são recalculadas com o novo CXP
  return { pi, descricao, cxp };
}

export async function removerItemManual(u: Usuario, pi: string) {
  if (u.papel !== "admin") throw new Error("Só o administrador geral remove itens cadastrados à mão.");
  await sql`delete from estoque_itens_manuais where pi = ${pi}`;
  // correlações com um PI que saiu do catálogo deixam de valer
  await sql`delete from mapa_itens where pi = ${pi} and not exists (select 1 from estoque_itens where pi = ${pi})`;
  await sql`delete from nota_caixas`;
}

export async function situacaoEstoque() {
  const [r] = await sql`select valor from config where chave = 'estoque_sincronizado'`;
  return r ? (JSON.parse(r.valor) as { em: string; origem: string; linhas: number; itens: number; semCxp: number }) : null;
}

/** Busca no catálogo (para a correção manual). */
export async function buscarNoEstoque(q: string) {
  const termo = q.trim();
  if (!termo) return [];
  const partes = termo.toUpperCase().split(/\s+/).slice(0, 6);
  const cond = partes.map((p) => sql`(e.pi = ${p} or unaccent(upper(e.descricao)) like ${"%" + p.normalize("NFD").replace(/[̀-ͯ]/g, "") + "%"})`).reduce((a, b) => sql`${a} and ${b}`);
  return sql<ItemEstoque[]>`select pi, descricao, cxp, manual from ${CATALOGO()} e where ${cond} order by descricao limit 30`;
}

const catalogo = cache(async () => indexar(await sql<ItemEstoque[]>`select pi, descricao, cxp, manual from ${CATALOGO()} c`));

// ------------------------------------------------------------------ correlação dos itens da NF

export type LinhaCorrelacao = {
  ref: string; n: number; codigo: string; descricao: string; infAd?: string; qtd: number; un: string;
  tamanho?: string; grade?: { tamanhos: number; qtdGrade: number; qtdItem: number } | null;
  confianca: Confianca; item: ItemEstoque | null; candidatos: (ItemEstoque & { pontos: number })[];
  caixas: { cheias: number; fracionada: number; total: number } | null;
};

type ItemCorrelacao = { ref: string; n: number; codigo: string; descricao: string; infAd?: string; qtd: number; un: string; tamanho?: string };

/** Quebra o item pela grade de tamanhos ("GRADE (36/05) (50/01)"): uma linha por tamanho, cada uma com o seu PI. */
function linhasDoItem(i: ItemNF): { linhas: ItemCorrelacao[]; grade: LinhaCorrelacao["grade"] } {
  const grade = lerGrade(i.infAd) ?? lerGrade(i.descricao);
  if (!grade || grade.length < 1) return { linhas: [{ ref: String(i.n), n: i.n, codigo: i.codigo, descricao: i.descricao, infAd: i.infAd, qtd: i.qtd, un: i.un }], grade: null };
  const infAd = semGrade(i.infAd ?? "").trim() || undefined;
  const desc = semGrade(i.descricao).trim();
  return {
    linhas: grade.map((g) => ({
      ref: `${i.n}:${g.tamanho}`, n: i.n, tamanho: g.tamanho, qtd: g.qtd, un: i.un,
      codigo: i.codigo ? `${i.codigo} TAM ${g.tamanho}` : "", descricao: `${desc} TAM ${g.tamanho}`, infAd,
    })),
    grade: { tamanhos: grade.length, qtdGrade: grade.reduce((s, g) => s + g.qtd, 0), qtdItem: i.qtd },
  };
}

export async function correlacionarNota(nota: { emit_cnpj: string; itens: ItemNF[] | null }) {
  const itens = nota.itens ?? [];
  const idx = await catalogo();
  if (!itens.length || !idx.porPi.size) return { linhas: [] as LinhaCorrelacao[], catalogoVazio: !idx.porPi.size };
  const expandidos = itens.map(linhasDoItem);
  const todas = expandidos.flatMap((e) => e.linhas);
  const chaves = [...new Set(todas.flatMap((i) => chavesAprendizado(i)))];
  const aprendidos = new Map(
    (await sql`select chave, pi from mapa_itens where emit_cnpj = ${nota.emit_cnpj} and chave in ${sql(chaves)}`).map((r) => [r.chave as string, r.pi as string]),
  );
  const linhas: LinhaCorrelacao[] = expandidos.flatMap((e) =>
    e.linhas.map((i, k) => {
      const aprendido = chavesAprendizado(i).map((c) => aprendidos.get(c)).find(Boolean);
      const r = correlacionar(idx, i, aprendido);
      return { ...i, grade: k === 0 ? e.grade : undefined, confianca: r.confianca, item: r.item, candidatos: r.candidatos, caixas: caixas(i.qtd, r.item?.cxp) };
    }),
  );
  return { linhas, catalogoVazio: false };
}

/** Linha (item ou tamanho da grade) identificada por "3" ou "3:36". */
function linhaPorRef(nota: { itens: ItemNF[] | null }, ref: string) {
  const n = Number(ref.split(":")[0]);
  const item = (nota.itens ?? []).find((i) => i.n === n);
  if (!item) return null;
  return linhasDoItem(item).linhas.find((l) => l.ref === ref) ?? null;
}

/** Grava a correlação escolhida pelo usuário: vale para esta e para as próximas NF do mesmo fornecedor. */
export async function confirmarCorrelacao(u: Usuario, nota: { emit_cnpj: string; itens: ItemNF[] | null }, ref: string, pi: string) {
  const item = linhaPorRef(nota, ref);
  if (!item) throw new Error("Item não encontrado na NF.");
  const [e] = await sql`select pi from ${CATALOGO()} c where pi = ${pi.trim().toUpperCase()}`;
  if (!e) throw new Error(`O PI ${pi} não existe no catálogo do estoque. Se o item está zerado e por isso não vem na planilha, cadastre o PI e a caixa-padrão à mão.`);
  for (const chave of chavesAprendizado(item))
    await sql`insert into mapa_itens (emit_cnpj, chave, pi, por) values (${nota.emit_cnpj}, ${chave}, ${e.pi}, ${u.nome})
              on conflict (emit_cnpj, chave) do update set pi = excluded.pi, por = excluded.por, em = now()`;
  await limparCaixasDoFornecedor(nota.emit_cnpj);
}

/** A correlação vale para todas as NF do fornecedor: as caixas guardadas delas são recalculadas. */
const limparCaixasDoFornecedor = (cnpj: string) => sql`delete from nota_caixas where nota_id in (select id from notas where emit_cnpj = ${cnpj})`;

export async function desfazerCorrelacao(nota: { emit_cnpj: string; itens: ItemNF[] | null }, ref: string) {
  const item = linhaPorRef(nota, ref);
  if (!item) return;
  await sql`delete from mapa_itens where emit_cnpj = ${nota.emit_cnpj} and chave in ${sql(chavesAprendizado(item))}`;
  await limparCaixasDoFornecedor(nota.emit_cnpj);
}

// ------------------------------------------------------------------ alocação das UZ (paletes) no WMS

export type SituacaoUz = { estado: "sem_planilha" | "sem_id_pa" | "sem_dados" | "ok" | "pendente"; total: number; pendentes: { uz: string; loc: string }[]; atualizadoEm: Date | null };

export async function situacaoUz(idPa: string | null): Promise<SituacaoUz> {
  const c = await configWms();
  if (!c.planilhaUz) return { estado: "sem_planilha", total: 0, pendentes: [], atualizadoEm: null };
  if (!idPa?.trim()) return { estado: "sem_id_pa", total: 0, pendentes: [], atualizadoEm: null };
  const uz = await sql<{ uz: string; loc: string; atualizado_em: Date }[]>`select uz, loc, atualizado_em from wms_uz where id_pa = ${idPa.trim()} order by uz`;
  if (!uz.length) return { estado: "sem_dados", total: 0, pendentes: [], atualizadoEm: null };
  const pendentes = uz.filter((x) => !x.loc.trim() || x.loc.trim().toUpperCase() === c.locVirtual).map((x) => ({ uz: x.uz, loc: x.loc }));
  return { estado: pendentes.length ? "pendente" : "ok", total: uz.length, pendentes, atualizadoEm: uz[0].atualizado_em };
}

/** Regra da armazenagem: com a exigência ligada, só armazena com todas as UZ do ID de PA fora da LOC virtual (REC). */
export async function bloqueioArmazenagem(nota: { numero: string; id_pa: string | null }): Promise<string | null> {
  const c = await configWms();
  if (!c.exigirUz) return null;
  const s = await situacaoUz(nota.id_pa);
  if (s.estado === "ok") return null;
  if (s.estado === "sem_id_pa") return `NF ${nota.numero}: informe o ID de PA da NF para conferir a alocação das UZ no WMS.`;
  if (s.estado === "pendente") return `NF ${nota.numero}: ${s.pendentes.length} de ${s.total} UZ ainda em ${c.locVirtual} (${s.pendentes.slice(0, 5).map((p) => p.uz).join(", ")}${s.pendentes.length > 5 ? "…" : ""}). Aloque todas antes de armazenar.`;
  return `NF ${nota.numero}: o ID de PA ${nota.id_pa} não aparece na planilha de alocação do WMS. Aguarde a próxima atualização.`;
}

/**
 * Importa a planilha de alocação das UZ (ainda não disponível). Colunas reconhecidas na 1ª linha:
 * ID de PA (ID_PA, IDPA, PA), UZ (UZ, PALETE) e localização (LOC, ENDERECO, LOCALIZACAO).
 */
export async function importarUz(arquivo: Uint8Array, nome: string) {
  if (arquivo.byteLength > TAMANHO_MAX_PLANILHA) throw new Error("A planilha de UZ passou de 20 MB; os dados atuais foram mantidos.");
  let linhas: unknown[][];
  if (/\.csv$/i.test(nome)) {
    const texto = new TextDecoder("utf-8").decode(arquivo);
    const sep = (texto.split("\n")[0].match(/;/g)?.length ?? 0) >= (texto.split("\n")[0].match(/,/g)?.length ?? 0) ? ";" : ",";
    linhas = texto.split(/\r?\n/).filter(Boolean).map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, "").trim()));
  } else linhas = (await readSheet(Buffer.from(arquivo))) as unknown[][];
  if (linhas.length > LINHAS_MAX_PLANILHA) throw new Error("A planilha de UZ tem linhas demais; os dados atuais foram mantidos.");
  const cab = cabecalho(linhas[0] ?? []);
  const acha = (...nomes: string[]) => cab.findIndex((c) => nomes.includes(c.replace(/[^A-Z]/g, "")));
  const iPa = acha("IDPA", "IDDEPA", "PA"), iUz = acha("UZ", "PALETE", "PALLET"), iLoc = acha("LOC", "LOCAL", "ENDERECO", "LOCALIZACAO");
  if (iPa < 0 || iUz < 0 || iLoc < 0) throw new Error("A planilha de UZ precisa das colunas ID de PA, UZ e LOC (ou ENDERECO).");
  const dados = new Map<string, { id_pa: string; uz: string; loc: string }>();
  for (const l of linhas.slice(1)) {
    const id_pa = String(l[iPa] ?? "").trim(), uz = String(l[iUz] ?? "").trim();
    if (id_pa && uz) dados.set(`${id_pa}|${uz}`, { id_pa, uz, loc: String(l[iLoc] ?? "").trim().toUpperCase() });
  }
  const lista = [...dados.values()];
  await sql.begin(async (tx) => {
    await tx`delete from wms_uz`;
    for (let i = 0; i < lista.length; i += 1000) await tx`insert into wms_uz ${tx(lista.slice(i, i + 1000), "id_pa", "uz", "loc")}`;
    await tx`insert into config (chave, valor) values ('uz_sincronizado', ${JSON.stringify({ em: new Date().toISOString(), registros: lista.length })})
             on conflict (chave) do update set valor = excluded.valor`;
  });
  return { registros: lista.length };
}

/** Atualiza tudo a partir do GitHub (chamado pelo agendamento diário e pelo botão na administração). */
export async function sincronizarDoGithub() {
  const c = await configWms();
  const estoque = await importarEstoque(await baixarDoGithub(c.planilhaEstoque), `GitHub: ${c.repo}/${c.planilhaEstoque}`);
  let uz: { registros: number } | null = null;
  if (c.planilhaUz) uz = await importarUz(await baixarDoGithub(c.planilhaUz), c.planilhaUz);
  return { estoque, uz };
}
