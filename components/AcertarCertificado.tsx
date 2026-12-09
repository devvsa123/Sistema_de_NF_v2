"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acaoAcertarCertificado, acaoSituacaoCertificado } from "@/app/acoes/certificado";

type Situacao = { tipoNf: "material" | "servico"; documento: { id: number; nome: string; assinaturas: string[] } | null; atual: "material" | "servico" | null; varios: boolean; erro?: string };
const NOME = { material: "Certificado de Recebimento de Bens (NF de material)", servico: "Certificado de Prestação de Serviços (NF de serviço)" } as const;

/** Controle / administrador geral: troca o modelo do certificado que acompanha o PDF da NF (ou acrescenta o que faltou). */
export function AcertarCertificado({ notaId }: { notaId: number }) {
  const router = useRouter();
  const [s, setS] = useState<Situacao | null>(null);
  const [aberto, setAberto] = useState(false);
  const [tipo, setTipo] = useState<"material" | "servico">("material");
  const [motivo, setMotivo] = useState("");
  const [aviso, setAviso] = useState<{ ok?: string; erro?: string }>({});
  const [pendente, iniciar] = useTransition();

  const abrir = () => iniciar(async () => {
    setAberto(true); setAviso({});
    const r = await acaoSituacaoCertificado(notaId);
    if ("erro" in r && r.erro && !("tipoNf" in r)) { setAviso({ erro: r.erro }); return; }
    const sit = r as Situacao;
    setS(sit);
    setTipo(sit.atual === "material" ? "servico" : sit.atual === "servico" ? "material" : sit.tipoNf);
  });
  const acertar = () => {
    if (!window.confirm(`Refazer o PDF da NF com o ${NOME[tipo]}? O PDF atual será substituído${s?.documento?.assinaturas.length ? " e as assinaturas dele precisarão ser feitas de novo" : ""}.`)) return;
    iniciar(async () => {
      const r = await acaoAcertarCertificado(notaId, tipo, motivo);
      setAviso(r);
      if (r.ok) { setAberto(false); setS(null); setMotivo(""); router.refresh(); }
    });
  };

  if (!aberto) return (
    <div className="mt-3 space-y-2">
      <button type="button" className="text-xs font-semibold text-marinha hover:underline" onClick={abrir} disabled={pendente}>
        {pendente ? "Conferindo o PDF da NF…" : "Acertar o certificado da NF (modelo de material ou de serviço)"}
      </button>
      {aviso.ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{aviso.ok}</p>}
    </div>
  );
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-slate-300 bg-white p-3">
      <div>
        <p className="text-sm font-semibold text-slate-900">Acertar o certificado da NF</p>
        <p className="mt-0.5 text-xs text-slate-600">
          O sistema refaz o PDF da NF: mantém as páginas da nota, tira o certificado atual e acrescenta o certificado do modelo escolhido,
          com os campos de assinatura. O PDF anterior é substituído e o tipo da NF passa a ser o do modelo. Tudo fica no histórico.
        </p>
      </div>
      {!s && !aviso.erro && <p className="text-sm text-slate-500">Conferindo o PDF da NF…</p>}
      {s && (
        <>
          <p className="text-sm text-slate-700">
            PDF da NF: <strong>{s.documento?.nome ?? "—"}</strong><br />
            Certificado atual: <strong>{s.atual ? NOME[s.atual] : "nenhum certificado encontrado no PDF"}</strong>
            {s.varios && <span className="text-amber-700"> (há mais de uma página de certificado: todas saem e fica só a nova)</span>}
          </p>
          {s.erro ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{s.erro}</p> : (
            <>
              <fieldset className="space-y-1 text-sm">
                <legend className="rotulo">Modelo correto</legend>
                {(["material", "servico"] as const).map((t) => (
                  <label key={t} className="flex items-center gap-2"><input type="radio" name={`cert-${notaId}`} checked={tipo === t} onChange={() => setTipo(t)} /> {NOME[t]}</label>
                ))}
              </fieldset>
              {!!s.documento?.assinaturas.length && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">
                  O PDF atual tem assinatura(s) de <strong>{s.documento.assinaturas.join(", ")}</strong>. Elas não passam para o PDF novo e precisam ser feitas de novo.
                </p>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <label className="block min-w-64 flex-1"><span className="rotulo">Motivo *</span>
                  <input className="campo" maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="ex.: NF digitalizada cadastrada como material; é serviço" /></label>
                <button type="button" className="botao h-10 text-sm" disabled={pendente || motivo.trim().length < 5 || (tipo === s.atual && !s.varios)} onClick={acertar}>
                  {pendente ? "Refazendo…" : "Refazer o PDF com este certificado"}
                </button>
                <button type="button" className="botao-sec h-10 text-sm" onClick={() => { setAberto(false); setAviso({}); }}>Cancelar</button>
              </div>
              {tipo === s.atual && !s.varios && <p className="text-xs text-slate-500">O PDF já está com este certificado.</p>}
            </>
          )}
        </>
      )}
      {aviso.erro && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{aviso.erro}</p>}
    </div>
  );
}
