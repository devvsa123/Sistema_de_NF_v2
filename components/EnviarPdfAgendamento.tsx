"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { acaoArquivoAgendamento, acaoIniciarAgendamento, acaoParteAgendamento, acaoVerificarEtiquetas } from "@/app/acoes/agendamento";
import { ResultadoEtiquetas } from "./ResultadoEtiquetas";
import type { Leitura, ResultadoEtiquetas as Resultado } from "@/lib/gs1";
import { mensagemDeErro, PAGINA_DESATUALIZADA } from "@/lib/erro-tela";

const PARTE = 3 * 1024 * 1024;
const MAXIMO = 25 * 1024 * 1024;

/**
 * Envio de um PDF do agendamento, em partes (PDF grande não esbarra no limite de cada requisição).
 * Sem `id`: é o PDF da NF que cria o agendamento (rascunho) e abre a página dele.
 */
export function EnviarPdfAgendamento({ id, tipo, rotulo, botao, ajuda, aceitaXml }: { id?: number; tipo: "nf" | "laudo" | "etiquetas"; rotulo: string; botao: string; ajuda?: string; aceitaXml?: boolean }) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [progresso, setProgresso] = useState("");
  const [erro, setErro] = useState("");
  const [chave, setChave] = useState(0);
  const [verificacao, setVerificacao] = useState<Resultado | null>(null);
  const router = useRouter();

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!arquivo) return;
    setErro("");
    if (arquivo.size > MAXIMO) { setErro(`O arquivo tem ${(arquivo.size / 1048576).toFixed(1)} MB; o limite é 25 MB. Reduza o PDF e envie de novo.`); return; }
    const xml = /\.xml$/i.test(arquivo.name) || /xml/.test(arquivo.type);
    if (xml && !aceitaXml) { setErro("Envie um arquivo PDF."); return; }
    if (!xml && !/\.pdf$/i.test(arquivo.name) && arquivo.type !== "application/pdf") { setErro(aceitaXml ? "Envie o XML da NF-e ou o PDF da DANFE." : "Envie um arquivo PDF. Se forem imagens, junte tudo num único PDF."); return; }
    setVerificacao(null);
    // etiquetas: o verificador lê os códigos GS1 no navegador; fora do padrão, o PDF não é enviado
    let leituras: Leitura[] | undefined;
    if (tipo === "etiquetas" && id) {
      try {
        setProgresso("Lendo os códigos das etiquetas…");
        const { lerCodigosDoPdf } = await import("@/lib/ler-codigos");
        leituras = await lerCodigosDoPdf(await arquivo.arrayBuffer(), (p, t) => setProgresso(`Lendo os códigos das etiquetas: página ${p} de ${t}…`));
        setProgresso("Conferindo as etiquetas…");
        const v = await acaoVerificarEtiquetas(id, leituras);
        if (v.erro || !v.resultado) throw new Error(v.erro ?? "Não foi possível verificar as etiquetas.");
        setVerificacao(v.resultado);
        if (!v.resultado.ok) { setProgresso(""); return; }
      } catch (er) {
        setProgresso("");
        setErro(er instanceof Error && er.message ? er.message : "Não foi possível ler o PDF das etiquetas. Confira se o arquivo abre normalmente e tente de novo.");
        console.error("Verificação das etiquetas falhou:", er);
        return;
      }
    }
    const envio = crypto.randomUUID();
    const total = Math.max(1, Math.ceil(arquivo.size / PARTE));
    try {
      for (let p = 0; p < total; p++) {
        setProgresso(total > 1 ? `Enviando parte ${p + 1} de ${total}…` : "Enviando…");
        const f = new FormData();
        f.set("envio", envio); f.set("parte", String(p)); f.set("dados", arquivo.slice(p * PARTE, Math.min(arquivo.size, (p + 1) * PARTE)));
        const r = await acaoParteAgendamento(f);
        if (r.erro) throw new Error(r.erro);
      }
      setProgresso(tipo === "nf" && !id ? "Lendo a NF…" : "Conferindo e guardando…");
      const base = { envio, total, tamanho: arquivo.size, nome: arquivo.name };
      if (!id) {
        const r = await acaoIniciarAgendamento(base);
        if (r.erro || !r.id) throw new Error(r.erro ?? "Não foi possível criar o agendamento.");
        router.push(`/agendamentos/${r.id}`);
        return;
      }
      const r = await acaoArquivoAgendamento({ ...base, id, tipo, leituras });
      if (r.erro) throw new Error(r.erro);
      setArquivo(null); setChave((c) => c + 1); setVerificacao(null);
      router.refresh();
    } catch (er) {
      setErro(mensagemDeErro(er));
      console.error("Envio do PDF do agendamento falhou:", er);
    } finally {
      setProgresso("");
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-2">
      <label className="block">
        <span className="rotulo">{rotulo}</span>
        <input key={chave} type="file" accept={aceitaXml ? ".xml,.pdf,application/pdf,text/xml,application/xml" : ".pdf,application/pdf"} required disabled={!!progresso} className="campo pt-1.5" onChange={(e) => { setArquivo(e.target.files?.[0] ?? null); setVerificacao(null); setErro(""); }} />
      </label>
      {ajuda && <p className="text-xs text-slate-500">{ajuda}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button className="botao h-9 text-sm" disabled={!arquivo || !!progresso}>{progresso ? "Aguarde…" : botao}</button>
        {progresso && <span className="text-xs text-slate-600">{progresso}</span>}
      </div>
      {verificacao && !verificacao.ok && <ResultadoEtiquetas r={verificacao} />}
      {erro && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {erro}
          {erro === PAGINA_DESATUALIZADA && <button type="button" className="ml-2 font-semibold underline" onClick={() => window.location.reload()}>Recarregar a página</button>}
        </p>
      )}
    </form>
  );
}
