import Link from "next/link";
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/lib/auth";
import { FormAcao } from "@/components/FormAcao";
import { acaoSolicitarCadastro } from "@/app/acoes/fornecedores";

export const metadata = { title: "Cadastro de fornecedor — Tramitação de NF" };

/** Página pública: o fornecedor pede o acesso com o CNPJ como login; o Depósito aprova. */
export default async function CadastroFornecedor() {
  if (await usuarioAtual()) redirect("/");
  return (
    <>
      <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Cadastro de fornecedor</h2>
      <p className="mb-6 mt-1 text-sm text-slate-500">
        Peça o acesso da sua empresa para acompanhar as suas NF e agendar as entregas no Depósito. O login será o <strong>CNPJ</strong>;
        o acesso é liberado depois da conferência do Depósito.
      </p>
      <FormAcao acao={acaoSolicitarCadastro} botao="Enviar solicitação" className="space-y-3" classeBotao="botao w-full">
        <label className="block"><span className="rotulo">CNPJ da empresa *</span><input name="cnpj" className="campo" inputMode="numeric" required placeholder="00.000.000/0000-00" autoComplete="username" /></label>
        <label className="block"><span className="rotulo">Razão social *</span><input name="razao_social" className="campo" required maxLength={200} autoComplete="organization" /></label>
        <label className="block"><span className="rotulo">Nome do responsável *</span><input name="responsavel" className="campo" required maxLength={120} autoComplete="name" /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="rotulo">E-mail *</span><input name="email" type="email" className="campo" required maxLength={120} autoComplete="email" /></label>
          <label className="block"><span className="rotulo">Telefone *</span><input name="telefone" type="tel" className="campo" required maxLength={40} autoComplete="tel" /></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="rotulo">Senha *</span><input name="senha" type="password" className="campo" required minLength={8} autoComplete="new-password" /></label>
          <label className="block"><span className="rotulo">Confirme a senha *</span><input name="confirmar" type="password" className="campo" required minLength={8} autoComplete="new-password" /></label>
        </div>
        <p className="text-xs text-slate-500">A senha precisa ter pelo menos 8 caracteres.</p>
        {/* campo-isca: fica escondido para pessoas */}
        <input name="site" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      </FormAcao>
      <p className="mt-6 text-center text-sm"><Link href="/login" className="font-medium text-marinha hover:underline">← Voltar para o login</Link></p>
    </>
  );
}
