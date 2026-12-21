import "server-only";
import { XMLParser } from "fast-xml-parser";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * DANFE (Documento Auxiliar da NF-e) montada a partir do XML autorizado, no leiaute retrato do Manual de Orientação
 * do Contribuinte: canhoto, emitente, quadro da DANFE com a chave e o código de barras (Code 128C), protocolo,
 * destinatário, faturas, cálculo do imposto, transportador, produtos (em várias folhas, se precisar) e dados adicionais.
 * Os dados vêm do próprio XML assinado pela SEFAZ, então a DANFE é fiel à NF-e.
 */

// ------------------------------------------------------------------ código de barras Code 128 (conjunto C, só dígitos)

const C128 = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132",
  "122231", "113222", "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212",
  "322112", "322211", "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311",
  "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", "111242", "121142", "121241", "114212",
  "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113",
  "411311", "113141", "114131", "311141", "411131", "211412", "211214", "211232",
];
const PARADA = "2331112";

/** Larguras alternadas (barra, espaço, barra…) em módulos do Code 128C para uma sequência de dígitos de tamanho par. */
export function code128c(digitos: string): number[] {
  if (!/^\d+$/.test(digitos) || digitos.length % 2) throw new Error("Code 128C precisa de quantidade par de dígitos.");
  const valores = [105];
  for (let i = 0; i < digitos.length; i += 2) valores.push(Number(digitos.slice(i, i + 2)));
  const soma = valores.reduce((s, v, i) => s + v * (i === 0 ? 1 : i), 0) % 103;
  return [...valores, soma].flatMap((v) => C128[v].split("").map(Number)).concat(PARADA.split("").map(Number));
}

// ------------------------------------------------------------------ leitura do XML (todos os campos da DANFE)

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", parseTagValue: false, removeNSPrefix: true, trimValues: true });
type No = Record<string, unknown>;
const no = (v: unknown): No => (v && typeof v === "object" && !Array.isArray(v) ? (v as No) : {});
const tx = (v: unknown) => (v === undefined || v === null || typeof v === "object" ? "" : String(v).trim());
const lista = (v: unknown): No[] => (v === undefined || v === null ? [] : Array.isArray(v) ? (v as No[]) : [v as No]);

const moeda = (v: unknown, casas = 2) => {
  const n = Number(tx(v));
  return tx(v) === "" || !Number.isFinite(n) ? "" : n.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
};
const cnpjFmt = (s: string) => (s.length === 14 ? s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : s.length === 11 ? s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : s);
const cepFmt = (s: string) => (s.length === 8 ? `${s.slice(0, 5)}-${s.slice(5)}` : s);
const dataFmt = (s: string) => { const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
const horaFmt = (s: string) => s.match(/T(\d{2}:\d{2}:\d{2})/)?.[1] ?? "";
const nNF = (s: string) => s.padStart(9, "0").replace(/^(\d{3})(\d{3})(\d{3})$/, "$1.$2.$3");
const FRETE: Record<string, string> = { "0": "0-Emitente", "1": "1-Destinatário", "2": "2-Terceiros", "3": "3-Próprio Rem.", "4": "4-Próprio Dest.", "9": "9-Sem Frete" };

export function dadosDanfe(xml: string) {
  // Mesmo cuidado do parser principal (lib/nfe.ts): NF-e legítima não usa DOCTYPE/entidades próprias.
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("O XML contém DOCTYPE/entidades, que não fazem parte de uma NF-e válida.");
  const raiz = no(parser.parse(xml));
  const proc = no(raiz.nfeProc);
  const inf = no(no(proc.NFe ?? raiz.NFe).infNFe);
  const prot = no(no(proc.protNFe).infProt);
  const ide = no(inf.ide), emit = no(inf.emit), ee = no(emit.enderEmit), dest = no(inf.dest), ed = no(dest.enderDest);
  const tot = no(no(inf.total).ICMSTot), transp = no(inf.transp), tr = no(transp.transporta), veic = no(transp.veicTransp);
  const cobr = no(inf.cobr), fat = no(cobr.fat), adic = no(inf.infAdic);
  const itens = lista(inf.det).map((d) => {
    const p = no(d.prod), imp = no(d.imposto);
    const icms = no(Object.values(no(imp.ICMS))[0]);
    const ipi = no(no(imp.IPI).IPITrib);
    return {
      codigo: tx(p.cProd), descricao: tx(p.xProd), infAd: tx(d.infAdProd), ncm: tx(p.NCM), cst: `${tx(icms.orig)}${tx(icms.CST) || tx(icms.CSOSN)}`,
      cfop: tx(p.CFOP), un: tx(p.uCom), qtd: moeda(p.qCom, 4), vUnit: moeda(p.vUnCom, 4), vTotal: moeda(p.vProd), vDesc: moeda(p.vDesc),
      bc: moeda(icms.vBC), vIcms: moeda(icms.vICMS), vIpi: moeda(ipi.vIPI), aIcms: moeda(icms.pICMS), aIpi: moeda(ipi.pIPI),
    };
  });
  const end = (e: No) => [tx(e.xLgr), tx(e.nro), tx(e.xCpl)].filter(Boolean).join(", ");
  return {
    chave: (tx(inf["@_Id"]) || tx(prot.chNFe)).replace(/\D/g, ""),
    numero: tx(ide.nNF), serie: tx(ide.serie), tpNF: tx(ide.tpNF) || "1", natOp: tx(ide.natOp), dhEmi: tx(ide.dhEmi) || tx(ide.dEmi), dhSaiEnt: tx(ide.dhSaiEnt),
    protocolo: tx(prot.nProt) ? `${tx(prot.nProt)} - ${dataFmt(tx(prot.dhRecbto))} ${horaFmt(tx(prot.dhRecbto))}` : "", cStat: tx(prot.cStat),
    emit: {
      nome: tx(emit.xNome), cnpj: cnpjFmt(tx(emit.CNPJ) || tx(emit.CPF)), ie: tx(emit.IE), iest: tx(emit.IEST),
      endereco: end(ee), bairro: tx(ee.xBairro), mun: tx(ee.xMun), uf: tx(ee.UF), cep: cepFmt(tx(ee.CEP)), fone: tx(ee.fone),
    },
    dest: {
      nome: tx(dest.xNome), doc: cnpjFmt(tx(dest.CNPJ) || tx(dest.CPF)), ie: tx(dest.IE),
      endereco: end(ed), bairro: tx(ed.xBairro), mun: tx(ed.xMun), uf: tx(ed.UF), cep: cepFmt(tx(ed.CEP)), fone: tx(ed.fone),
    },
    fatura: tx(fat.nFat) ? `Fatura ${tx(fat.nFat)} · Valor original R$ ${moeda(fat.vOrig)} · Desconto R$ ${moeda(fat.vDesc) || "0,00"} · Líquido R$ ${moeda(fat.vLiq)}` : "",
    dups: lista(cobr.dup).map((d) => ({ n: tx(d.nDup), venc: dataFmt(tx(d.dVenc)), v: moeda(d.vDup) })),
    tot: {
      vBC: moeda(tot.vBC), vICMS: moeda(tot.vICMS), vBCST: moeda(tot.vBCST), vST: moeda(tot.vST), vProd: moeda(tot.vProd), vFrete: moeda(tot.vFrete),
      vSeg: moeda(tot.vSeg), vDesc: moeda(tot.vDesc), vOutro: moeda(tot.vOutro), vIPI: moeda(tot.vIPI), vNF: moeda(tot.vNF), vTotTrib: moeda(tot.vTotTrib),
    },
    transp: {
      nome: tx(tr.xNome), frete: FRETE[tx(transp.modFrete)] ?? tx(transp.modFrete), antt: tx(veic.RNTC), placa: tx(veic.placa), ufPlaca: tx(veic.UF),
      doc: cnpjFmt(tx(tr.CNPJ) || tx(tr.CPF)), endereco: tx(tr.xEnder), mun: tx(tr.xMun), uf: tx(tr.UF), ie: tx(tr.IE),
      vols: lista(transp.vol).map((v) => ({ q: tx(v.qVol), esp: tx(v.esp), marca: tx(v.marca), num: tx(v.nVol), pb: moeda(v.pesoB, 3), pl: moeda(v.pesoL, 3) })),
    },
    itens,
    infCpl: tx(adic.infCpl), infFisco: tx(adic.infAdFisco),
  };
}

// ------------------------------------------------------------------ desenho

const A4: [number, number] = [595.28, 841.89];
const M = 14;
const W = A4[0] - 2 * M;
const PRETO = rgb(0, 0, 0);

type Ctx = { doc: PDFDocument; f: PDFFont; b: PDFFont; pag: PDFPage };

function limpo(f: PDFFont, s: string) {
  let out = "";
  for (const c of String(s ?? "").replace(/[\r\n\t]+/g, " ")) { try { f.encodeText(c); out += c; } catch { out += "?"; } }
  return out;
}

function quebrar(f: PDFFont, s: string, tam: number, largura: number) {
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of limpo(f, s).split(/\s+/).filter(Boolean)) {
    const t = atual ? `${atual} ${palavra}` : palavra;
    if (f.widthOfTextAtSize(t, tam) <= largura) { atual = t; continue; }
    if (atual) linhas.push(atual);
    atual = palavra;
    while (f.widthOfTextAtSize(atual, tam) > largura && atual.length > 1) {
      let k = atual.length;
      while (k > 1 && f.widthOfTextAtSize(atual.slice(0, k), tam) > largura) k--;
      linhas.push(atual.slice(0, k)); atual = atual.slice(k);
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

function escrever(c: Ctx, s: string, x: number, y: number, o: { tam?: number; negrito?: boolean; largura?: number; alinhar?: "esq" | "centro" | "dir" } = {}) {
  const f = o.negrito ? c.b : c.f, tam = o.tam ?? 7;
  let t = limpo(f, s);
  if (o.largura) while (t.length > 1 && f.widthOfTextAtSize(t, tam) > o.largura) t = t.slice(0, -1);
  const w = f.widthOfTextAtSize(t, tam);
  const dx = o.alinhar === "dir" && o.largura ? o.largura - w : o.alinhar === "centro" && o.largura ? (o.largura - w) / 2 : 0;
  c.pag.drawText(t, { x: x + dx, y, size: tam, font: f, color: PRETO });
}

/** Caixa com rótulo pequeno no alto e o valor embaixo (o padrão da DANFE). y = topo da caixa. */
function caixa(c: Ctx, x: number, y: number, w: number, h: number, rotulo: string, valor = "", o: { tam?: number; negrito?: boolean; alinhar?: "esq" | "centro" | "dir" } = {}) {
  c.pag.drawRectangle({ x, y: y - h, width: w, height: h, borderColor: PRETO, borderWidth: 0.5 });
  if (rotulo) escrever(c, rotulo.toUpperCase(), x + 1.5, y - 5.5, { tam: 4.6, largura: w - 3 });
  if (valor) escrever(c, valor, x + 2, y - h + 3, { tam: o.tam ?? 7, negrito: o.negrito, largura: w - 4, alinhar: o.alinhar });
}

/** Linha de caixas lado a lado (larguras proporcionais). */
function linha(c: Ctx, y: number, h: number, campos: [string, string, number, ("esq" | "centro" | "dir")?][], x0 = M, largura = W) {
  const total = campos.reduce((s, k) => s + k[2], 0);
  let x = x0;
  for (const [r, v, peso, al] of campos) { const w = (peso / total) * largura; caixa(c, x, y, w, h, r, v, { alinhar: al }); x += w; }
  return y - h;
}

function titulo(c: Ctx, s: string, y: number) {
  escrever(c, s, M, y - 6.5, { tam: 6, negrito: true });
  return y - 8;
}

function codigoBarras(c: Ctx, chave: string, x: number, y: number, w: number, h: number) {
  const larguras = code128c(chave);
  const modulos = larguras.reduce((s, n) => s + n, 0);
  const m = w / modulos;
  let px = x;
  larguras.forEach((n, i) => {
    if (i % 2 === 0) c.pag.drawRectangle({ x: px, y: y - h, width: n * m, height: h, color: PRETO });
    px += n * m;
  });
}

type D = ReturnType<typeof dadosDanfe>;
const COLS: [string, number, "esq" | "centro" | "dir"][] = [
  ["CÓDIGO", 44, "esq"], ["DESCRIÇÃO DO PRODUTO / SERVIÇO", 150, "esq"], ["NCM/SH", 32, "centro"], ["CST", 18, "centro"], ["CFOP", 20, "centro"],
  ["UN", 18, "centro"], ["QUANT.", 38, "dir"], ["VALOR UNIT.", 40, "dir"], ["VALOR TOTAL", 44, "dir"], ["B.CÁLC ICMS", 38, "dir"],
  ["VALOR ICMS", 32, "dir"], ["VALOR IPI", 30, "dir"], ["ALÍQ. ICMS", 22, "dir"], ["ALÍQ. IPI", 20, "dir"],
];

/** Cabeçalho (emitente + quadro da DANFE + chave/código de barras + protocolo). Devolve o y abaixo dele. */
function cabecalho(c: Ctx, d: D, y: number, folha: number, folhas: number) {
  const h = 92, wEmit = W * 0.4, wDanfe = W * 0.16, wChave = W - wEmit - wDanfe;
  // emitente
  c.pag.drawRectangle({ x: M, y: y - h, width: wEmit, height: h, borderColor: PRETO, borderWidth: 0.5 });
  escrever(c, "IDENTIFICAÇÃO DO EMITENTE", M + 2, y - 6, { tam: 4.6 });
  let yy = y - 20;
  for (const l of quebrar(c.b, d.emit.nome, 9, wEmit - 8).slice(0, 3)) { escrever(c, l, M + 4, yy, { tam: 9, negrito: true, largura: wEmit - 8, alinhar: "centro" }); yy -= 11; }
  for (const l of [d.emit.endereco, `${d.emit.bairro} - ${d.emit.cep}`, `${d.emit.mun} - ${d.emit.uf}${d.emit.fone ? ` · Fone: ${d.emit.fone}` : ""}`]) {
    for (const q of quebrar(c.f, l, 6.5, wEmit - 8).slice(0, 2)) { escrever(c, q, M + 4, yy, { tam: 6.5, largura: wEmit - 8, alinhar: "centro" }); yy -= 8; }
  }
  // quadro DANFE
  const xD = M + wEmit;
  c.pag.drawRectangle({ x: xD, y: y - h, width: wDanfe, height: h, borderColor: PRETO, borderWidth: 0.5 });
  escrever(c, "DANFE", xD, y - 14, { tam: 12, negrito: true, largura: wDanfe, alinhar: "centro" });
  escrever(c, "Documento Auxiliar da", xD, y - 23, { tam: 5.5, largura: wDanfe, alinhar: "centro" });
  escrever(c, "Nota Fiscal Eletrônica", xD, y - 30, { tam: 5.5, largura: wDanfe, alinhar: "centro" });
  escrever(c, "0 - ENTRADA", xD + 6, y - 42, { tam: 5.5 });
  escrever(c, "1 - SAÍDA", xD + 6, y - 49, { tam: 5.5 });
  c.pag.drawRectangle({ x: xD + wDanfe - 22, y: y - 51, width: 12, height: 12, borderColor: PRETO, borderWidth: 0.5 });
  escrever(c, d.tpNF, xD + wDanfe - 22, y - 48, { tam: 9, negrito: true, largura: 12, alinhar: "centro" });
  escrever(c, `Nº ${nNF(d.numero)}`, xD, y - 64, { tam: 7.5, negrito: true, largura: wDanfe, alinhar: "centro" });
  escrever(c, `SÉRIE ${d.serie.padStart(3, "0")}`, xD, y - 73, { tam: 7, negrito: true, largura: wDanfe, alinhar: "centro" });
  escrever(c, `FOLHA ${folha}/${folhas}`, xD, y - 82, { tam: 6.5, largura: wDanfe, alinhar: "centro" });
  // chave e código de barras
  const xC = xD + wDanfe;
  c.pag.drawRectangle({ x: xC, y: y - h, width: wChave, height: h, borderColor: PRETO, borderWidth: 0.5 });
  codigoBarras(c, d.chave, xC + 8, y - 5, wChave - 16, 30);
  c.pag.drawLine({ start: { x: xC, y: y - 39 }, end: { x: xC + wChave, y: y - 39 }, thickness: 0.5, color: PRETO });
  escrever(c, "CHAVE DE ACESSO", xC + 2, y - 44.5, { tam: 4.6 });
  escrever(c, d.chave.replace(/(\d{4})(?=\d)/g, "$1 "), xC + 2, y - 54, { tam: 7.2, negrito: true, largura: wChave - 4, alinhar: "centro" });
  c.pag.drawLine({ start: { x: xC, y: y - 58 }, end: { x: xC + wChave, y: y - 58 }, thickness: 0.5, color: PRETO });
  escrever(c, "Consulta de autenticidade no portal nacional da NF-e", xC + 2, y - 68, { tam: 6.5, largura: wChave - 4, alinhar: "centro" });
  escrever(c, "www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora", xC + 2, y - 76, { tam: 6.5, largura: wChave - 4, alinhar: "centro" });
  y -= h;
  y = linha(c, y, 18, [["NATUREZA DA OPERAÇÃO", d.natOp, 60], ["PROTOCOLO DE AUTORIZAÇÃO DE USO", d.protocolo, 40, "centro"]]);
  y = linha(c, y, 18, [["INSCRIÇÃO ESTADUAL", d.emit.ie, 34], ["INSC. ESTADUAL DO SUBST. TRIBUT.", d.emit.iest, 33], ["CNPJ / CPF", d.emit.cnpj, 33]]);
  return y;
}

function cabecalhoItens(c: Ctx, y: number) {
  const total = COLS.reduce((s, k) => s + k[1], 0);
  let x = M;
  for (const [r, peso] of COLS) {
    const w = (peso / total) * W;
    c.pag.drawRectangle({ x, y: y - 12, width: w, height: 12, borderColor: PRETO, borderWidth: 0.5 });
    for (const [k, l] of quebrar(c.f, r, 4.4, w - 2).slice(0, 2).entries()) escrever(c, l, x + 1, y - 5 - k * 5, { tam: 4.4, largura: w - 2, alinhar: "centro" });
    x += w;
  }
  return y - 12;
}

/** Linhas de um item (a descrição quebra em várias linhas; as informações adicionais do produto vão logo abaixo). */
function linhasDoItem(c: Ctx, it: D["itens"][number]) {
  const total = COLS.reduce((s, k) => s + k[1], 0);
  const wDesc = (COLS[1][1] / total) * W - 3;
  const desc = quebrar(c.f, it.descricao, 6, wDesc);
  const extra = it.infAd ? quebrar(c.f, it.infAd, 5.4, wDesc) : [];
  return { desc, extra, altura: 3 + (desc.length + extra.length) * 7 };
}

function desenharItem(c: Ctx, it: D["itens"][number], y: number) {
  const total = COLS.reduce((s, k) => s + k[1], 0);
  const { desc, extra, altura } = linhasDoItem(c, it);
  const valores = [it.codigo, "", it.ncm, it.cst, it.cfop, it.un, it.qtd, it.vUnit, it.vTotal, it.bc, it.vIcms, it.vIpi, it.aIcms, it.aIpi];
  let x = M;
  COLS.forEach(([, peso, al], i) => {
    const w = (peso / total) * W;
    c.pag.drawLine({ start: { x, y }, end: { x, y: y - altura }, thickness: 0.3, color: PRETO });
    if (i === 1) {
      desc.forEach((l, k) => escrever(c, l, x + 1.5, y - 7 - k * 7, { tam: 6, largura: w - 3 }));
      extra.forEach((l, k) => escrever(c, l, x + 1.5, y - 7 - (desc.length + k) * 7, { tam: 5.4, largura: w - 3 }));
    } else escrever(c, valores[i], x + 1, y - 7, { tam: 5.8, largura: w - 2, alinhar: al });
    x += w;
  });
  c.pag.drawLine({ start: { x: M + W, y }, end: { x: M + W, y: y - altura }, thickness: 0.3, color: PRETO });
  c.pag.drawLine({ start: { x: M, y: y - altura }, end: { x: M + W, y: y - altura }, thickness: 0.2, color: rgb(0.6, 0.6, 0.6) });
  return y - altura;
}

/** Monta a DANFE em PDF a partir do XML da NF-e (de preferência o autorizado, com o protocolo). */
export async function danfeDoXml(xml: string): Promise<Uint8Array> {
  const d = dadosDanfe(xml);
  if (d.chave.length !== 44) throw new Error("Chave de acesso não encontrada no XML.");
  // 1ª passada só para saber quantas folhas a DANFE terá ("FOLHA 1/3")
  const ensaio = await montar(d, 0);
  return (await montar(d, ensaio.getPageCount())).save();
}

async function montar(d: D, folhas: number) {
  const doc = await PDFDocument.create();
  doc.setTitle(`DANFE NF-e ${d.numero} - ${d.emit.nome}`);
  doc.setProducer("Sistema de Tramitação de NF");
  doc.setCreator("Sistema de Tramitação de NF (DANFE gerada a partir do XML da NF-e)");
  const f = await doc.embedFont(StandardFonts.Helvetica), b = await doc.embedFont(StandardFonts.HelveticaBold);
  const c: Ctx = { doc, f, b, pag: doc.addPage(A4) };

  const LIMITE_RODAPE = M + 14;

  let y = A4[1] - M;
  // canhoto
  const hCanhoto = 34;
  c.pag.drawRectangle({ x: M, y: y - hCanhoto, width: W * 0.82, height: hCanhoto, borderColor: PRETO, borderWidth: 0.5 });
  escrever(c, `RECEBEMOS DE ${d.emit.nome} OS PRODUTOS/SERVIÇOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO`, M + 2, y - 7, { tam: 5.2, largura: W * 0.82 - 4 });
  escrever(c, `EMISSÃO: ${dataFmt(d.dhEmi)} · VALOR TOTAL: R$ ${d.tot.vNF} · DESTINATÁRIO: ${d.dest.nome}`, M + 2, y - 14, { tam: 5.2, largura: W * 0.82 - 4 });
  caixa(c, M, y - 17, W * 0.2, hCanhoto - 17, "DATA DE RECEBIMENTO");
  caixa(c, M + W * 0.2, y - 17, W * 0.62, hCanhoto - 17, "IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR");
  c.pag.drawRectangle({ x: M + W * 0.82, y: y - hCanhoto, width: W * 0.18, height: hCanhoto, borderColor: PRETO, borderWidth: 0.5 });
  escrever(c, "NF-e", M + W * 0.82, y - 10, { tam: 9, negrito: true, largura: W * 0.18, alinhar: "centro" });
  escrever(c, `Nº ${nNF(d.numero)}`, M + W * 0.82, y - 20, { tam: 7, negrito: true, largura: W * 0.18, alinhar: "centro" });
  escrever(c, `SÉRIE ${d.serie.padStart(3, "0")}`, M + W * 0.82, y - 29, { tam: 7, negrito: true, largura: W * 0.18, alinhar: "centro" });
  y -= hCanhoto + 3;
  c.pag.drawLine({ start: { x: M, y }, end: { x: M + W, y }, thickness: 0.4, color: PRETO, dashArray: [2, 2] });
  y -= 4;

  y = cabecalho(c, d, y, 1, folhas);
  y = titulo(c, "DESTINATÁRIO / REMETENTE", y);
  y = linha(c, y, 18, [["NOME / RAZÃO SOCIAL", d.dest.nome, 58], ["CNPJ / CPF", d.dest.doc, 24, "centro"], ["DATA DA EMISSÃO", dataFmt(d.dhEmi), 18, "centro"]]);
  y = linha(c, y, 18, [["ENDEREÇO", d.dest.endereco, 46], ["BAIRRO / DISTRITO", d.dest.bairro, 24], ["CEP", d.dest.cep, 12, "centro"], ["DATA DA SAÍDA/ENTRADA", dataFmt(d.dhSaiEnt), 18, "centro"]]);
  y = linha(c, y, 18, [["MUNICÍPIO", d.dest.mun, 36], ["FONE / FAX", d.dest.fone, 18], ["UF", d.dest.uf, 6, "centro"], ["INSCRIÇÃO ESTADUAL", d.dest.ie, 22], ["HORA DA SAÍDA/ENTRADA", horaFmt(d.dhSaiEnt), 18, "centro"]]);
  y = titulo(c, "FATURA / DUPLICATAS", y);
  const dupTexto = d.dups.length ? d.dups.map((x) => `${x.n} · venc. ${x.venc} · R$ ${x.v}`).join("     ") : d.fatura || "—";
  const dupLinhas = quebrar(c.f, dupTexto, 6.5, W - 6).slice(0, 3);
  const hDup = 6 + dupLinhas.length * 8;
  c.pag.drawRectangle({ x: M, y: y - hDup, width: W, height: hDup, borderColor: PRETO, borderWidth: 0.5 });
  dupLinhas.forEach((l, k) => escrever(c, l, M + 3, y - 9 - k * 8, { tam: 6.5 }));
  y -= hDup;
  y = titulo(c, "CÁLCULO DO IMPOSTO", y);
  y = linha(c, y, 18, [["BASE DE CÁLC. DO ICMS", d.tot.vBC, 1, "dir"], ["VALOR DO ICMS", d.tot.vICMS, 1, "dir"], ["BASE DE CÁLC. ICMS S.T.", d.tot.vBCST, 1, "dir"], ["VALOR DO ICMS SUBST.", d.tot.vST, 1, "dir"], ["V. APROX. DOS TRIBUTOS", d.tot.vTotTrib, 1, "dir"], ["V. TOTAL DOS PRODUTOS", d.tot.vProd, 1.2, "dir"]]);
  y = linha(c, y, 18, [["VALOR DO FRETE", d.tot.vFrete, 1, "dir"], ["VALOR DO SEGURO", d.tot.vSeg, 1, "dir"], ["DESCONTO", d.tot.vDesc, 1, "dir"], ["OUTRAS DESPESAS", d.tot.vOutro, 1, "dir"], ["VALOR TOTAL DO IPI", d.tot.vIPI, 1, "dir"], ["V. TOTAL DA NOTA", d.tot.vNF, 1.2, "dir"]]);
  y = titulo(c, "TRANSPORTADOR / VOLUMES TRANSPORTADOS", y);
  y = linha(c, y, 18, [["NOME / RAZÃO SOCIAL", d.transp.nome, 40], ["FRETE", d.transp.frete, 14], ["CÓDIGO ANTT", d.transp.antt, 12], ["PLACA DO VEÍCULO", d.transp.placa, 12], ["UF", d.transp.ufPlaca, 5, "centro"], ["CNPJ / CPF", d.transp.doc, 17]]);
  y = linha(c, y, 18, [["ENDEREÇO", d.transp.endereco, 45], ["MUNICÍPIO", d.transp.mun, 25], ["UF", d.transp.uf, 5, "centro"], ["INSCRIÇÃO ESTADUAL", d.transp.ie, 25]]);
  const v = d.transp.vols[0] ?? { q: "", esp: "", marca: "", num: "", pb: "", pl: "" };
  y = linha(c, y, 18, [["QUANTIDADE", d.transp.vols.length > 1 ? String(d.transp.vols.reduce((s, x) => s + (Number(x.q) || 0), 0)) : v.q, 1], ["ESPÉCIE", v.esp, 1.4], ["MARCA", v.marca, 1.4], ["NUMERAÇÃO", v.num, 1.2], ["PESO BRUTO", v.pb, 1.2, "dir"], ["PESO LÍQUIDO", v.pl, 1.2, "dir"]]);

  // dados adicionais (no pé da 1ª folha)
  const hAdic = 84;
  const yAdic = M + hAdic + 10;
  const desenharAdicionais = () => {
    escrever(c, "DADOS ADICIONAIS", M, yAdic + 3, { tam: 6, negrito: true });
    caixa(c, M, yAdic, W * 0.66, hAdic, "INFORMAÇÕES COMPLEMENTARES");
    quebrar(c.f, d.infCpl, 5.6, W * 0.66 - 6).slice(0, 12).forEach((l, k) => escrever(c, l, M + 3, yAdic - 12 - k * 6.4, { tam: 5.6 }));
    caixa(c, M + W * 0.66, yAdic, W * 0.34, hAdic, "RESERVADO AO FISCO");
    quebrar(c.f, d.infFisco, 5.6, W * 0.34 - 6).slice(0, 12).forEach((l, k) => escrever(c, l, M + W * 0.66 + 3, yAdic - 12 - k * 6.4, { tam: 5.6 }));
  };
  desenharAdicionais();
  const rodape = () => escrever(c, "DANFE gerada pelo Sistema de Tramitação de NF a partir do XML autorizado da NF-e (consulte a autenticidade pela chave de acesso).", M, M - 6, { tam: 5 });
  rodape();

  y = titulo(c, "DADOS DOS PRODUTOS / SERVIÇOS", y);
  y = cabecalhoItens(c, y);
  let limite = yAdic + 12, folha = 1;
  for (const it of d.itens) {
    const a = linhasDoItem(c, it).altura;
    if (y - a < limite) {
      folha++;
      c.pag = doc.addPage(A4);
      y = cabecalho(c, d, A4[1] - M, folha, Math.max(folhas, folha));
      y = titulo(c, "DADOS DOS PRODUTOS / SERVIÇOS (continuação)", y);
      y = cabecalhoItens(c, y);
      limite = LIMITE_RODAPE;
      rodape();
    }
    y = desenharItem(c, it, y);
  }
  return doc;
}
