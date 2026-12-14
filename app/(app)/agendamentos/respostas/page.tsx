import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { podeAnalisarAgendamento } from "@/lib/agendamento";
import { CAMPOS_RESPOSTA, listarRespostas, type RespostaPronta } from "@/lib/respostas";
import { acaoExcluirResposta, acaoSalvarResposta } from "@/app/acoes/agendamento";
import { FormAcao } from "@/components/FormAcao";
import { Cabecalho } from "@/components/ui";
import { dataHora } from "@/lib/format";

export const metadata = { title: "Respostas prontas — Atendimento" };

function Campos({ r }: { r?: RespostaPronta }) {
  return (
    <div className="grid gap-3">
      {r && <input type="hidden" name="id" value={r.id} />}
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <label className="block"><span className="rotulo">Título (aparece no botão da sugestão) *</span><input name="titulo" required maxLength={120} defaultValue={r?.titulo} className="campo" placeholder="Ex.: Não consigo anexar as etiquetas" /></label>
        <label className="block"><span className="rotulo">Ordem</span><input name="ordem" type="number" defaultValue={r?.ordem ?? 0} className="campo" /></label>
      </div>
      <label className="block">
        <span className="rotulo">Palavras-chave (separadas por vírgula)</span>
        <input name="palavras" defaultValue={r?.palavras} className="campo" placeholder="Ex.: anexar, enviar, etiqueta, não consigo" />
        <span className="mt-1 block text-xs text-slate-500">Quando a mensagem do fornecedor tem essas palavras, a resposta aparece como 💡 sugestão na conversa (acentos e maiúsculas não importam).</span>
      </label>
      <label className="block"><span className="rotulo">Texto *</span><textarea name="texto" required maxLength={4000} rows={r ? Math.min(18, Math.max(5, r.texto.split("\n").length + 1)) : 8} defaultValue={r?.texto} className="campo font-[inherit]" /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="ativo" defaultChecked={r ? r.ativo : true} /> Ativa (aparece na conversa)</label>
    </div>
  );
}

export default async function RespostasProntas() {
  const u = await exigirUsuario();
  if (!(await podeAnalisarAgendamento(u))) redirect("/agendamentos");
  const lista = await listarRespostas(true);
  return (
    <div className="space-y-4">
      <Cabecalho titulo="Respostas prontas" descricao="Textos-modelo para responder os fornecedores na conversa do agendamento. Na conversa, as respostas cujas palavras-chave aparecem na mensagem do fornecedor surgem como 💡 sugestão; todas ficam em 📋 Respostas prontas. Ao clicar, o texto vai para a caixa de mensagem já preenchido com os dados do agendamento, para revisar e enviar.">
        <Link href="/agendamentos/atendimento" className="botao-sec">← Atendimento</Link>
      </Cabecalho>

      <details className="cartao p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-slate-800">Campos que você pode usar no texto</summary>
        <p className="mt-2 text-slate-600">Escreva o campo entre chaves; na conversa ele é trocado pelo dado do agendamento aberto.</p>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {CAMPOS_RESPOSTA.map(([k, d]) => <li key={k}><code className="rounded bg-slate-100 px-1 text-xs">{`{${k}}`}</code> <span className="text-slate-600">{d}</span></li>)}
        </ul>
      </details>

      <details className="cartao p-4">
        <summary className="cursor-pointer font-semibold text-marinha">+ Nova resposta pronta</summary>
        <FormAcao acao={acaoSalvarResposta} botao="Salvar resposta" className="mt-3 space-y-3"><Campos /></FormAcao>
      </details>

      <ul className="space-y-3">
        {lista.map((r) => (
          <li key={r.id}>
            <details className={`cartao p-4 ${r.ativo ? "" : "opacity-60"}`}>
              <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-semibold text-slate-900">{r.titulo}</span>
                {!r.ativo && <span className="rounded bg-slate-200 px-1.5 text-[10px] font-bold uppercase text-slate-600">inativa</span>}
                <span className="text-xs text-slate-500">{r.palavras || "sem palavras-chave (só na lista)"}</span>
                {r.atualizado_por && <span className="ml-auto text-[11px] text-slate-400">editada por {r.atualizado_por} · {dataHora(r.atualizado_em)}</span>}
              </summary>
              <FormAcao acao={acaoSalvarResposta} botao="Salvar alterações" className="mt-3 space-y-3"><Campos r={r} /></FormAcao>
              <FormAcao acao={acaoExcluirResposta} botao="Excluir esta resposta" classeBotao="mt-2 text-xs font-medium text-red-700 hover:underline" confirmar={`Excluir a resposta “${r.titulo}”?`}>
                <input type="hidden" name="id" value={r.id} />
              </FormAcao>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
