/**
 * Verificador das etiquetas GS1 do fornecedor, conforme o Manual de Embalagem e Acondicionamento (MAR 71000/522N), itens 4 e 5.
 *
 * O navegador lê os códigos do PDF (GS1 DataMatrix e GS1-128) e manda o conteúdo lido; aqui ficam as regras, usadas
 * no servidor (que decide) — sem dependências de servidor, para poder ser testado à parte.
 *
 * - Etiqueta de material (Tabela 7): DataMatrix com GTIN (01), NSN (7001), fabricação (11), lote (10), OC (400), CODEMP (90).
 * - Etiqueta logística (Tabela 6): DataMatrix com os mesmos dados + quantidade (37) e SSCC (00), e um GS1-128 com o SSCC (00).
 */

/** Um código lido no PDF (o que o leitor de códigos devolve). */
export type Leitura = { formato: string; simbologia: string; texto: string; pagina: number; arquivo?: number }; // arquivo: nº do PDF quando são vários

/** Dados que o agendamento traz para o cruzamento. */
export type ContextoEtiquetas = {
  oc: string | null;
  hoje: string; // AAAA-MM-DD
  itens: {
    n: number; descricao: string; gtins: string[]; lotes: { lote: string; fab: string | null }[];
    pis?: string[];          // PI escrito na própria NF (código, descrição ou informações do item, ou o NSN completo)
    pisProvaveis?: string[]; // PI pela correlação com o catálogo do estoque (confirmada ou de alta confiança)
  }[];
  ssccUsados: { sscc: string; codigo: string }[]; // SSCC já usados em outros agendamentos (código do agendamento)
};

export type Etiqueta = {
  tipo: "material" | "logistica";
  pagina: number;
  arquivo?: number;
  gtin?: string; nsn?: string; fab?: string; lote?: string; oc?: string; codemp?: string; qtd?: number; sscc?: string;
};

export type ResultadoEtiquetas = {
  ok: boolean;
  erros: string[];
  avisos: string[];
  etiquetas: Etiqueta[];
  lineares: string[]; // SSCC lidos nos GS1-128
  resumo: string;
  verificadoEm: string;
  arquivos?: string[]; // nomes dos PDFs verificados juntos (quando são vários)
  cruzamento?: ItemCruzado[]; // itens da NF × etiquetas de item (pelo NSN/PI e pelo GTIN)
};

/** Um item da NF e as etiquetas de item que correspondem a ele. */
export type ItemCruzado = {
  n: number; descricao: string; pis: string[]; origem: "nf" | "catalogo" | null;
  etiquetas: number; // etiquetas de item encontradas para o item
  por: "pi" | "gtin" | null;
  gtin: boolean; // a NF informa o GTIN do item
};

/** PI (NIIN brasileiro, começa com 19) dentro do NSN: 4 dígitos da classe + 9 do NIIN. */
export const piDoNsn = (nsn?: string) => (nsn && /^\d{13}$/.test(nsn) && nsn.slice(4, 6) === "19" ? nsn.slice(4) : null);
const local = (arquivo: number | undefined, pagina: number) => (arquivo ? `Arquivo ${arquivo}, página ${pagina}` : `Página ${pagina}`);

const GS = "\u001d";
/** Identificadores de aplicação (AI) usados: tamanho fixo (n) ou variável (até max). */
const AIS: Record<string, { fixo?: number; max?: number; nome: string }> = {
  "00": { fixo: 18, nome: "SSCC" },
  "01": { fixo: 14, nome: "GTIN" },
  "02": { fixo: 14, nome: "GTIN do conteúdo" },
  "10": { max: 20, nome: "lote" },
  "11": { fixo: 6, nome: "fabricação" },
  "13": { fixo: 6, nome: "data de embalagem" },
  "15": { fixo: 6, nome: "consumir até" },
  "17": { fixo: 6, nome: "validade" },
  "21": { max: 20, nome: "número de série" },
  "37": { max: 8, nome: "quantidade" },
  "240": { max: 30, nome: "identificação adicional" },
  "241": { max: 30, nome: "código do cliente" },
  "400": { max: 30, nome: "ordem de compra" },
  "7001": { fixo: 13, nome: "NSN" },
  "90": { max: 30, nome: "CODEMP" },
  "91": { max: 90, nome: "uso interno" }, "92": { max: 90, nome: "uso interno" }, "93": { max: 90, nome: "uso interno" },
  "94": { max: 90, nome: "uso interno" }, "95": { max: 90, nome: "uso interno" }, "96": { max: 90, nome: "uso interno" },
  "97": { max: 90, nome: "uso interno" }, "98": { max: 90, nome: "uso interno" }, "99": { max: 90, nome: "uso interno" },
};

/** Separa a cadeia GS1 ("0107898…<GS>10LOTE…") nos seus campos. Lança erro com o motivo quando não é uma cadeia GS1 válida. */
export function lerCadeiaGS1(texto: string): Record<string, string> {
  let s = texto.startsWith("]") ? texto.slice(3) : texto;
  if (s.startsWith(GS)) s = s.slice(1);
  const campos: Record<string, string> = {};
  while (s.length) {
    const ai = ["2", "3", "4"].map((n) => s.slice(0, Number(n))).find((c) => AIS[c]);
    if (!ai) throw new Error(`identificador de aplicação desconhecido em "${s.slice(0, 6)}…"`);
    const def = AIS[ai];
    s = s.slice(ai.length);
    let valor: string;
    if (def.fixo) {
      valor = s.slice(0, def.fixo);
      if (valor.length !== def.fixo || valor.includes(GS)) throw new Error(`o campo ${def.nome} (${ai}) deve ter ${def.fixo} caracteres`);
      s = s.slice(def.fixo);
    } else {
      const fim = s.indexOf(GS);
      valor = fim < 0 ? s : s.slice(0, fim);
      if (!valor.length || valor.length > def.max!) throw new Error(`o campo ${def.nome} (${ai}) está vazio ou longo demais`);
      s = fim < 0 ? "" : s.slice(fim);
    }
    if (s.startsWith(GS)) s = s.slice(1);
    if (campos[ai] !== undefined) throw new Error(`o campo ${def.nome} (${ai}) aparece duas vezes`);
    campos[ai] = valor;
  }
  return campos;
}

/** Dígito verificador GS1 (GTIN-8/12/13/14, SSCC). */
export function digitoOk(n: string) {
  if (!/^\d{8,18}$/.test(n)) return false;
  const d = [...n].map(Number);
  const soma = d.slice(0, -1).reverse().reduce((s, x, i) => s + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (soma % 10)) % 10 === d[d.length - 1];
}

/** Base do GTIN (sem o indicador e sem o dígito): liga o GTIN-14 da caixa ao GTIN-13 do item. */
export const baseGtin = (g: string) => g.padStart(14, "0").slice(1, 13);
/** GTIN-14 (como vem no código) → como aparece no item: 13 dígitos quando começa com 0. */
export const gtinLegivel = (g: string) => (g.startsWith("0") ? g.slice(1) : g);
/** AAMMDD → AAAA-MM-DD (dia 00 = último dia do mês, como manda a GS1). Null quando inválida. */
export function dataGS1(v: string): string | null {
  if (!/^\d{6}$/.test(v)) return null;
  const a = 2000 + Number(v.slice(0, 2)), m = Number(v.slice(2, 4));
  let d = Number(v.slice(4, 6));
  if (m < 1 || m > 12) return null;
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  if (d === 0) d = ultimo;
  if (d > ultimo) return null;
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
const br = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "—");
const nsnFmt = (n?: string) => (n && n.length === 13 ? `${n.slice(0, 4)}-${n.slice(4, 6)}-${n.slice(6, 9)}-${n.slice(9)}` : n ?? "—");
const soDig = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");

const MATERIAL = ["01", "7001", "11", "10", "400", "90"];
const LOGISTICA = ["01", "7001", "11", "10", "400", "90", "37", "00"];

export function verificarEtiquetas(leituras: Leitura[], ctx: ContextoEtiquetas): ResultadoEtiquetas {
  const erros: string[] = [], avisos: string[] = [];
  const etiquetas: Etiqueta[] = [], lineares: string[] = [];
  const vistos = new Set<string>();

  for (const l of leituras) {
    const chave = `${l.arquivo ?? 0}|${l.pagina}|${l.formato}|${l.texto}`;
    if (vistos.has(chave)) continue; // o mesmo código lido duas vezes na mesma página
    vistos.add(chave);
    const onde = local(l.arquivo, l.pagina);
    const ehMatriz = /datamatrix/i.test(l.formato), ehLinear = /code.?128|gs1.?128/i.test(l.formato);
    if (!ehMatriz && !ehLinear) {
      erros.push(`${onde}: há um código ${l.formato}. O manual exige GS1 DataMatrix (bidimensional) e GS1-128 (linear); QR Code e outros não são aceitos.`);
      continue;
    }
    if (ehMatriz && l.simbologia !== "]d2") {
      erros.push(`${onde}: um DataMatrix não está no padrão GS1 (é um DataMatrix comum). Configure o programa de etiquetas para “GS1 DataMatrix”.`);
      continue;
    }
    if (ehLinear && l.simbologia !== "]C1") {
      erros.push(`${onde}: um código de barras linear é Code-128 comum, não GS1-128. Configure o programa de etiquetas para “GS1-128”.`);
      continue;
    }
    let c: Record<string, string>;
    try {
      c = lerCadeiaGS1(l.texto);
    } catch (e) {
      erros.push(`${onde}: o conteúdo de um código GS1 não pôde ser interpretado (${(e as Error).message}).`);
      continue;
    }
    if (ehLinear) {
      if (!c["00"]) erros.push(`${onde}: o GS1-128 deve trazer o SSCC (00).`);
      else lineares.push(c["00"]);
      continue;
    }
    const logistica = c["00"] !== undefined || c["37"] !== undefined;
    const e: Etiqueta = {
      tipo: logistica ? "logistica" : "material", pagina: l.pagina, ...(l.arquivo ? { arquivo: l.arquivo } : {}), gtin: c["01"], nsn: c["7001"], lote: c["10"], oc: c["400"], codemp: c["90"],
      qtd: c["37"] !== undefined ? Number(c["37"]) : undefined, sscc: c["00"],
    };
    const nome = logistica ? `${onde}, etiqueta da caixa${e.sscc ? ` SSCC ${e.sscc}` : ""}` : `${onde}, etiqueta do item${e.gtin ? ` GTIN ${gtinLegivel(e.gtin)}` : ""}`;
    const falta = (logistica ? LOGISTICA : MATERIAL).filter((ai) => c[ai] === undefined).map((ai) => `${AIS[ai].nome} (${ai})`);
    if (falta.length) erros.push(`${nome}: falta no DataMatrix ${falta.join(", ")}.`);
    if (e.gtin) {
      if (!digitoOk(e.gtin)) erros.push(`${nome}: o GTIN ${e.gtin} tem o dígito verificador errado.`);
      else if (logistica && e.gtin.startsWith("0")) erros.push(`${nome}: a caixa usa o GTIN do item (${gtinLegivel(e.gtin)}). A caixa deve ter o seu GTIN-14 (indicador de 1 a 9).`);
      else if (!logistica && !e.gtin.startsWith("0")) erros.push(`${nome}: o item usa um GTIN-14 (${e.gtin}). A etiqueta do item deve ter o GTIN-13.`);
    }
    if (e.sscc && !digitoOk(e.sscc)) erros.push(`${nome}: o SSCC tem o dígito verificador errado.`);
    if (e.nsn && !/^\d{13}$/.test(e.nsn)) erros.push(`${nome}: o NSN (7001) deve ter 13 dígitos.`);
    if (c["11"] !== undefined) {
      const f = dataGS1(c["11"]);
      if (!f) erros.push(`${nome}: a data de fabricação (11) “${c["11"]}” é inválida (formato AAMMDD).`);
      else if (f > ctx.hoje) erros.push(`${nome}: a data de fabricação ${br(f)} está no futuro.`);
      e.fab = f ?? undefined;
    }
    if (e.qtd !== undefined && !(e.qtd > 0)) erros.push(`${nome}: a quantidade (37) deve ser maior que zero.`);
    if (e.oc && ctx.oc && soDig(e.oc) !== soDig(ctx.oc)) erros.push(`${nome}: a OC da etiqueta (${e.oc}) é diferente da OC deste agendamento (${ctx.oc}).`);
    if (e.codemp && e.codemp.length !== 5) avisos.push(`${nome}: o CODEMP (NCAGE) “${e.codemp}” não tem 5 caracteres.`);
    etiquetas.push(e);
  }

  const mats = etiquetas.filter((e) => e.tipo === "material"), caixas = etiquetas.filter((e) => e.tipo === "logistica");
  if (!etiquetas.length && !lineares.length) {
    erros.push("Nenhum código GS1 foi encontrado no PDF. Envie o PDF gerado pelo programa de etiquetas ou, se for digitalizado, com boa resolução (300 dpi) e sem cortes.");
  } else {
    if (!mats.length) erros.push("O PDF não traz etiquetas de item (etiqueta de material, Tabela 7 do manual).");
    if (!caixas.length) erros.push("O PDF não traz etiquetas de caixa (etiqueta logística, Tabela 6 do manual).");
  }

  // CODEMP: o mesmo em todas as etiquetas
  const codemps = [...new Set(etiquetas.map((e) => e.codemp).filter(Boolean))];
  if (codemps.length > 1) erros.push(`O CODEMP (NCAGE) varia entre as etiquetas: ${codemps.join(", ")}. Deve ser o código do fornecedor, igual em todas.`);

  // SSCC: único por caixa, com GS1-128 correspondente, e nunca reaproveitado de outra entrega
  const contagem = new Map<string, number>();
  for (const e of caixas) if (e.sscc) contagem.set(e.sscc, (contagem.get(e.sscc) ?? 0) + 1);
  for (const [s, n] of contagem) if (n > 1) erros.push(`O SSCC ${s} se repete em ${n} etiquetas de caixa. Cada caixa deve ter um SSCC próprio.`);
  for (const e of caixas) if (e.sscc && !lineares.includes(e.sscc))
    erros.push(`${local(e.arquivo, e.pagina)}, caixa SSCC ${e.sscc}: o código de barras linear GS1-128 com este SSCC não foi encontrado (ou não pôde ser lido).`);
  for (const s of new Set(lineares)) if (!caixas.some((e) => e.sscc === s))
    avisos.push(`O GS1-128 com o SSCC ${s} não tem DataMatrix de caixa com o mesmo SSCC.`);
  for (const u of ctx.ssccUsados) if (contagem.has(u.sscc)) erros.push(`O SSCC ${u.sscc} já foi usado no agendamento ${u.codigo}. O SSCC identifica uma única caixa e não pode ser reaproveitado.`);

  // item × caixa: mesma base de GTIN → mesmo NSN, lote e fabricação
  const porBase = new Map<string, { mats: Etiqueta[]; caixas: Etiqueta[] }>();
  for (const e of etiquetas) if (e.gtin) {
    const b = baseGtin(e.gtin);
    if (!porBase.has(b)) porBase.set(b, { mats: [], caixas: [] });
    porBase.get(b)![e.tipo === "material" ? "mats" : "caixas"].push(e);
  }
  const divergencias = new Map<string, string[]>(); // mesma divergência em vários GTIN vira uma mensagem só
  for (const { mats: m, caixas: cx } of porBase.values()) {
    const ref = m[0] ?? cx[0];
    const g = m[0] ? gtinLegivel(m[0].gtin!) : cx[0].gtin!;
    const nome = `GTIN ${g}`;
    for (const [campo, rotulo, fmt] of [["nsn", "NSN", nsnFmt], ["lote", "Lote", (v?: string) => v ?? "—"], ["fab", "Fabricação", br]] as const) {
      const valores = [...new Set([...m, ...cx].map((e) => e[campo]).filter((v): v is string => !!v))];
      if (valores.length > 1) {
        const onde = (v: string) => [m.some((e) => e[campo] === v) && "item", cx.some((e) => e[campo] === v) && "caixa"].filter(Boolean).join(" e ");
        const msg = `${rotulo} diferente entre as etiquetas${campo === "fab" ? " (lida nos códigos, formato GS1 AAMMDD)" : ""}: ${valores.map((v) => `${fmt(v)} (${onde(v)})`).join(" × ")}`;
        divergencias.set(msg, [...(divergencias.get(msg) ?? []), g]);
      }
    }
    if (m.length && !cx.length) avisos.push(`${nome} (NSN ${nsnFmt(ref.nsn)}): há etiqueta do item, mas nenhuma etiqueta de caixa.`);
    if (!m.length && cx.length) avisos.push(`Caixa GTIN ${cx[0].gtin} (NSN ${nsnFmt(ref.nsn)}): há etiqueta da caixa, mas nenhuma etiqueta do item.`);
  }

  for (const [msg, gs] of divergencias) erros.push(`${msg} — ${gs.length > 1 ? `GTIN ${gs.join(", ")}` : `GTIN ${gs[0]}`}.`);

  // cruzamento com a NF: GTIN, lote e fabricação informados no XML
  const gtinsNF = new Map<string, (typeof ctx.itens)[number]>();
  for (const it of ctx.itens) for (const g of it.gtins) if (/^\d{8,14}$/.test(g) && digitoOk(g)) gtinsNF.set(baseGtin(g), it);
  if (gtinsNF.size) {
    const foraDaNF: string[] = [];
    for (const [b, { mats: m, caixas: cx }] of porBase) {
      const it = gtinsNF.get(b);
      const g = m[0] ? gtinLegivel(m[0].gtin!) : cx[0].gtin!;
      if (!it) { foraDaNF.push(g); continue; }
      if (it.lotes.length) {
        const lotesNF = it.lotes.map((x) => x.lote.toUpperCase());
        const onde = (campo: "lote" | "fab", v: string) => {
          const i = m.some((e) => e[campo] === v), c = cx.some((e) => e[campo] === v);
          return i && c ? "etiquetas do item e da caixa" : i ? "etiqueta do item" : "etiqueta da caixa";
        };
        for (const lote of new Set([...m, ...cx].map((e) => e.lote).filter((v): v is string => !!v)))
          if (!lotesNF.includes(lote.toUpperCase()))
            erros.push(`GTIN ${g}: o lote ${lote} (${onde("lote", lote)}) não é o lote informado na NF para o item ${it.n} (${it.lotes.map((x) => x.lote).join(", ")}).`);
        const fabs = it.lotes.map((x) => x.fab).filter((f): f is string => !!f);
        if (fabs.length) for (const fab of new Set([...m, ...cx].map((e) => e.fab).filter((v): v is string => !!v))) {
          if (fabs.includes(fab)) continue;
          const trocada = `${fab.slice(0, 4)}-${fab.slice(8, 10)}-${fab.slice(5, 7)}`;
          const dica = fabs.includes(trocada) ? " Parece que o dia e o mês foram trocados no código: no GS1 a data é AAMMDD (ano, mês, dia)." : "";
          erros.push(`GTIN ${g}: a fabricação ${br(fab)} lida no código (${onde("fab", fab)}) é diferente da informada na NF para o item ${it.n} (${fabs.map(br).join(", ")}).${dica}`);
        }
      }
    }
    if (foraDaNF.length) erros.push(`${foraDaNF.length > 1 ? `Os GTIN ${foraDaNF.join(", ")} das etiquetas não constam` : `O GTIN ${foraDaNF[0]} das etiquetas não consta`} em nenhum item da NF.`);
    // sem PI conhecido, o item é conferido só pelo GTIN (com PI, a falta é apontada no cruzamento pelo NSN)
    for (const it of ctx.itens) if (!(it.pis?.length || it.pisProvaveis?.length) && it.gtins.some((g) => gtinsNF.has(baseGtin(g)) && !porBase.has(baseGtin(g))))
      avisos.push(`O item ${it.n} da NF (${it.descricao}) não tem etiqueta no PDF.`);
  }

  // cruzamento com a NF pelo NSN (7001) das etiquetas de item: o NIIN do NSN é o PI do item
  const cruzamento: ItemCruzado[] = [];
  if (ctx.itens.length) {
    const etiquetaPi = new Map<string, Etiqueta[]>();
    for (const e of mats) { const pi = piDoNsn(e.nsn); if (pi) etiquetaPi.set(pi, [...(etiquetaPi.get(pi) ?? []), e]); }
    const certos = new Set(ctx.itens.flatMap((i) => i.pis ?? []));
    const provaveis = new Set(ctx.itens.flatMap((i) => i.pisProvaveis ?? []));
    const todosCertos = ctx.itens.every((i) => (i.pis ?? []).length > 0);
    const algumPi = certos.size + provaveis.size > 0;
    const usadas = new Set<Etiqueta>();
    for (const it of ctx.itens) {
      const pis = it.pis?.length ? it.pis : it.pisProvaveis ?? [];
      const origem = it.pis?.length ? "nf" : pis.length ? "catalogo" : null;
      const porPi = pis.flatMap((pi) => etiquetaPi.get(pi) ?? []);
      const bases = new Set(it.gtins.filter((g) => /^\d{8,14}$/.test(g) && digitoOk(g)).map(baseGtin));
      const porGtin = mats.filter((e) => e.gtin && bases.has(baseGtin(e.gtin)));
      porPi.forEach((e) => usadas.add(e)); porGtin.forEach((e) => usadas.add(e));
      const qtd = new Set([...porPi, ...porGtin]).size;
      cruzamento.push({ n: it.n, descricao: it.descricao, pis, origem, etiquetas: qtd, por: porPi.length ? "pi" : porGtin.length ? "gtin" : null, gtin: bases.size > 0 });
      // GTIN do item, mas o NSN aponta outro PI
      if (it.pis?.length) for (const e of porGtin) {
        const pi = piDoNsn(e.nsn);
        if (pi && !it.pis.includes(pi))
          erros.push(`${local(e.arquivo, e.pagina)}, etiqueta do item GTIN ${gtinLegivel(e.gtin!)}: o GTIN é do item ${it.n} da NF (PI ${it.pis.join(", ")}), mas o NSN ${nsnFmt(e.nsn)} da etiqueta é do PI ${pi}.`);
      }
      if (mats.length && !qtd && pis.length) {
        const desc = pis.every((pi) => it.descricao.includes(pi)) ? it.descricao : `${it.descricao}, PI ${pis.join(", ")}`;
        const txt = `O item ${it.n} da NF (${desc}) não tem etiqueta de item: nenhuma etiqueta traz o NSN com este PI.`;
        (origem === "nf" ? erros : avisos).push(txt);
      }
    }
    // etiquetas de item que não correspondem a nenhum item da NF
    if (algumPi) {
      const fora = new Map<string, Etiqueta>();
      for (const e of mats) {
        if (usadas.has(e)) continue;
        const pi = piDoNsn(e.nsn);
        if (pi && (certos.has(pi) || provaveis.has(pi))) continue;
        fora.set(e.nsn ?? e.gtin ?? `${e.arquivo}|${e.pagina}`, e);
      }
      for (const e of fora.values()) {
        const pi = piDoNsn(e.nsn);
        const txt = `${local(e.arquivo, e.pagina)}, etiqueta do item${e.gtin ? ` GTIN ${gtinLegivel(e.gtin)}` : ""}: o NSN ${nsnFmt(e.nsn)}${pi ? ` (PI ${pi})` : ""} não corresponde a nenhum item da NF. Confira se a etiqueta é deste material.`;
        (todosCertos ? erros : avisos).push(txt);
      }
    }
  }

  const unicos = (l: string[]) => [...new Set(l)];
  const r = unicos(erros), a = unicos(avisos);
  const resumo = `${mats.length} etiqueta(s) de item e ${caixas.length} de caixa lidas` + (r.length ? ` · ${r.length} problema(s)` : " · conforme o manual") + (a.length ? ` · ${a.length} aviso(s)` : "");
  return { ok: r.length === 0, erros: r, avisos: a, etiquetas, lineares, resumo, verificadoEm: new Date().toISOString(), ...(cruzamento.length ? { cruzamento } : {}) };
}
