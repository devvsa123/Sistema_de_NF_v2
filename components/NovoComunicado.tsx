"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { FormAcao } from "@/components/FormAcao";
import { acaoNotasDaEmpresa, acaoNovoComunicado } from "@/app/acoes/comunicados";

type Empresa = { cnpj: string; nome: string; emails: string[]; usuarioId: number | null };
type Nota = { id: number; numero: string; status: string; emissao: string; valor: string };

const fmtCnpj = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
const brl = (v: string) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Depósito: nova mensagem a uma empresa (com a NF, se for sobre uma). Mostra antes de enviar se a empresa tem e-mail cadastrado. */
export function NovoComunicado({ empresas, inicial }: { empresas: Empresa[]; inicial?: string }) {
  const [busca, setBusca] = useState("");
  const [cnpj, setCnpj] = useState(inicial ?? "");
  const [notas, setNotas] = useState<Nota[]>([]);
  const [carregando, iniciar] = useTransition();
  const escolhida = empresas.find((e) => e.cnpj === cnpj);
  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const d = q.replace(/\D/g, "");
    if (!q) return empresas.slice(0, 50);
    return empresas.filter((e) => e.nome.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(q) || (d.length >= 3 && e.cnpj.includes(d))).slice(0, 50);
  }, [busca, empresas]);

  function escolher(c: string) {
    setCnpj(c);
    setNotas([]);
    if (c) iniciar(async () => setNotas(await acaoNotasDaEmpresa(c)));
  }
  // empresa já escolhida ao abrir (link "Nova mensagem" de outra tela): carrega as NF dela
  useEffect(() => {
    if (inicial) iniciar(async () => setNotas(await acaoNotasDaEmpresa(inicial)));
  }, [inicial]);

  return (
    <FormAcao acao={acaoNovoComunicado} botao="Enviar mensagem à empresa" className="space-y-3">
      <input type="hidden" name="cnpj" value={cnpj} />
      {!escolhida ? (
        <div>
          <label className="block"><span className="rotulo">Empresa *</span>
            <input value={busca} onChange={(e) => setBusca(e.target.value)} className="campo" placeholder="Digite o nome ou o CNPJ" autoFocus />
          </label>
          <ul className="mt-1 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {filtradas.map((e) => (
              <li key={e.cnpj}>
                <button type="button" onClick={() => escolher(e.cnpj)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-sky-50">
                  <span className="min-w-0"><span className="block truncate font-medium text-slate-900">{e.nome}</span><span className="text-xs text-slate-500">{fmtCnpj(e.cnpj)}</span></span>
                  {e.emails.length ? <span className="shrink-0 text-[11px] text-emerald-700">✉️ {e.emails.length} e-mail(s)</span>
                    : <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">sem e-mail</span>}
                </button>
              </li>
            ))}
            {!filtradas.length && <li className="px-3 py-3 text-sm text-slate-500">Nenhuma empresa com acesso à ferramenta encontrada.</li>}
          </ul>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm"><span className="font-semibold text-slate-900">{escolhida.nome}</span> <span className="text-xs text-slate-500">{fmtCnpj(escolhida.cnpj)}</span></p>
            <button type="button" onClick={() => { setCnpj(""); setNotas([]); }} className="text-xs font-medium text-marinha hover:underline">Trocar empresa</button>
          </div>
          {escolhida.emails.length ? (
            <p className="mt-1 text-xs text-emerald-700">✉️ A mensagem também vai por e-mail para: {escolhida.emails.join(", ")}</p>
          ) : (
            <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">
              ⚠️ <b>Esta empresa não tem e-mail cadastrado.</b> A mensagem fica só na ferramenta (aparece no sino quando a empresa entrar).
              {escolhida.usuarioId && <> <Link href={`/admin/usuarios/${escolhida.usuarioId}`} className="font-medium underline" target="_blank">Cadastrar o e-mail</Link> e depois reenviar em Controle de e-mails.</>}
            </p>
          )}
        </div>
      )}
      {escolhida && (
        <label className="block"><span className="rotulo">Nota fiscal (opcional)</span>
          <select name="nota_id" className="campo" defaultValue="" disabled={carregando} key={cnpj + notas.length}>
            <option value="">{carregando ? "Carregando as NF…" : notas.length ? "Mensagem geral (sem NF)" : "Mensagem geral (nenhuma NF desta empresa no sistema)"}</option>
            {notas.map((n) => <option key={n.id} value={n.id}>NF {n.numero} · {n.emissao} · {brl(n.valor)}</option>)}
          </select>
        </label>
      )}
      <label className="block"><span className="rotulo">Assunto *</span><input name="assunto" required maxLength={150} className="campo" placeholder="Ex.: Recebimento suspenso na sexta-feira, 18/12" /></label>
      <label className="block"><span className="rotulo">Mensagem *</span><textarea name="texto" required maxLength={4000} rows={7} className="campo font-[inherit]" placeholder="Escreva a mensagem à empresa." /></label>
      <p className="text-xs text-slate-500">A empresa vê a mensagem como enviada pelo <b>Depósito</b> (sem o seu nome). Ela pode responder uma vez a cada mensagem sua; você encerra a conversa quando quiser, e ela fica arquivada.</p>
    </FormAcao>
  );
}
