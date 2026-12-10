/**
 * Leitura dos códigos de barras de um PDF no NAVEGADOR (sem custo de servidor): cada página é desenhada em ~300 dpi
 * (pdf.js) e lida pelo ZXing (WebAssembly, servido pela própria ferramenta em /zxing). Só para componentes do cliente.
 * Página sem nenhum código lido é tentada de novo em resolução maior (etiqueta pequena ou digitalização fraca).
 */
import type { Leitura } from "./gs1";

const DPI = [300, 450];
const LADO_MAX = 7000; // px: limite do canvas

let preparado = false;

export async function lerCodigosDoPdf(dados: ArrayBuffer, progresso?: (pagina: number, total: number) => void): Promise<Leitura[]> {
  const [pdfjs, zx] = await Promise.all([import("pdfjs-dist"), import("zxing-wasm/reader")]);
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  if (!preparado) {
    zx.prepareZXingModule({ overrides: { locateFile: (p: string, prefix: string) => (p.endsWith(".wasm") ? "/zxing/zxing_reader.wasm" : prefix + p) } });
    preparado = true;
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(dados) }).promise;
  const leituras: Leitura[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      progresso?.(n, doc.numPages);
      const pagina = await doc.getPage(n);
      for (const dpi of DPI) {
        const base = pagina.getViewport({ scale: 1 });
        const escala = Math.min(dpi / 72, LADO_MAX / Math.max(base.width, base.height));
        const vp = pagina.getViewport({ scale: escala });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await pagina.render({ canvasContext: ctx, viewport: vp }).promise;
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        canvas.width = canvas.height = 0; // libera a memória
        const r = await zx.readBarcodes(img, { formats: ["DataMatrix", "Code128", "QRCode"], tryHarder: true, maxNumberOfSymbols: 255, textMode: "Plain" });
        const validos = r.filter((x) => x.isValid);
        if (validos.length || dpi === DPI[DPI.length - 1]) {
          for (const x of validos) leituras.push({ formato: x.format, simbologia: x.symbologyIdentifier, texto: x.text, pagina: n });
          break;
        }
      }
      pagina.cleanup();
    }
  } finally {
    await doc.destroy();
  }
  return leituras;
}
