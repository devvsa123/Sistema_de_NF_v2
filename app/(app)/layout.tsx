import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { exigirUsuario, podeCadastrar, podeGerirUsuarios, type Usuario } from "@/lib/auth";
import { Lateral, type GrupoMenu } from "@/components/Nav";
import { Icone } from "@/components/Icone";
import { acaoSair } from "@/app/acoes/auth";
import { Avisos } from "@/components/Avisos";
import { RegistrarRota } from "@/components/BotaoVoltar";
import { conversasAguardando, podeAnalisarAgendamento } from "@/lib/agendamento";
import { comunicadosPendentes } from "@/lib/comunicados";

const PAPEL: Record<string, string> = { admin: "Administrador geral", interno: "Usuário interno", consulta: "Consulta", empresa: "Fornecedor" };

export default async function LayoutApp({ children }: LayoutProps<"/">) {
  const u = await exigirUsuario();
  const operador = u.papel === "admin" || u.papel === "interno";
  // atendimento aos fornecedores (só depende do usuário, sem ir ao banco)
  const atende = await podeAnalisarAgendamento(u);

  const montarGrupos = (aResponder: number, comunicados: number): GrupoMenu[] => {
    return [
    {
      titulo: "Operação",
      itens: [
        ...(operador ? [{ href: "/", rotulo: "Minha fila", icone: "fila" }, { href: "/mensagens", rotulo: "Mensagens", icone: "mensagem" }] : []),
        { href: "/notas", rotulo: u.papel === "empresa" ? "Minhas notas" : "Notas fiscais", icone: "notas" },
        ...(podeCadastrar(u) ? [{ href: "/notas/nova", rotulo: "Cadastrar NF", icone: "novo" }] : []),
        { href: "/agendamentos", rotulo: u.papel === "empresa" ? "Agendar entrega" : "Agendamentos", icone: "calendario" },
        ...(atende ? [{ href: "/agendamentos/atendimento", rotulo: "Atendimento", icone: "mensagem", contador: aResponder + comunicados }] : []),
        ...(u.papel === "empresa" ? [{ href: "/agendamentos/atendimento", rotulo: "Conversas com o Depósito", icone: "mensagem", contador: aResponder },
          { href: "/comunicados", rotulo: "Mensagens do Depósito", icone: "mensagem", contador: comunicados }] : []),
      ],
    },
    ...(u.papel !== "empresa"
      ? [{ titulo: "Mapas de devolução", itens: [
          { href: "/mapas", rotulo: "Mapas de devolução", icone: "notas" },
          ...(podeCadastrar(u) ? [{ href: "/mapas/novo", rotulo: "Cadastrar mapa", icone: "novo" }] : []),
        ] }]
      : []),
    ...(u.papel !== "empresa"
      ? [{ titulo: "Análises", itens: [{ href: "/gerencial", rotulo: "Gerencial", icone: "grafico" }, { href: "/relatorios", rotulo: "Relatório mensal", icone: "relatorio" }] }]
      : []),
    ...(u.papel === "admin"
      ? [{
          titulo: "Administração",
          itens: [
            { href: "/admin/caminho", rotulo: "Caminho da tramitação", icone: "caminho" },
            { href: "/admin/usuarios", rotulo: "Usuários", icone: "usuarios" },
            { href: "/admin/agendamento", rotulo: "Agendamento (horários)", icone: "calendario" },
            { href: "/admin/laudo", rotulo: "Modelos de documentos", icone: "relatorio" },
            { href: "/admin/documentos", rotulo: "Documentos da NF", icone: "notas" },
            { href: "/admin/amostragem", rotulo: "Contagem por pesagem", icone: "notas" },
            { href: "/admin/estoque", rotulo: "Estoque (WMS)", icone: "importar" },
            { href: "/admin/importar", rotulo: "Importar planilha", icone: "importar" },
          ],
        }]
      : podeGerirUsuarios(u)
        ? [{ titulo: "Administração", itens: [{ href: "/admin/usuarios", rotulo: "Usuários e empresas", icone: "usuarios" }] }]
        : []),
    { titulo: "Ajuda", itens: [{ href: "/manual", rotulo: "Manual do usuário", icone: "manual" }] },
  ];
  };

  const botao = "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-white/5 hover:text-white";
  const usuario = { nome: u.nome, papel: u.gerencia_usuarios && u.papel !== "admin" ? "Administrador de usuários" : PAPEL[u.papel] };
  const rodape = (
    <div className="mt-1 space-y-0.5">
      <Link href="/trocar-senha" className={botao}><Icone nome="senha" className="h-4 w-4 text-slate-500" /> Trocar senha</Link>
      <form action={acaoSair}>
        <button className={`${botao} cursor-pointer`}><Icone nome="sair" className="h-4 w-4 text-slate-500" /> Sair</button>
      </form>
    </div>
  );
  return (
    <div className="min-h-screen">
      {/* os contadores do menu (conversas/comunicados) vão ao banco: ficam fora do caminho
          crítico, o menu aparece sem os selos e eles entram logo em seguida */}
      <Suspense fallback={<Lateral grupos={montarGrupos(0, 0)} usuario={usuario} rodape={rodape} />}>
        <LateralComContadores u={u} atende={atende} montarGrupos={montarGrupos} usuario={usuario} rodape={rodape} />
      </Suspense>
      <div className="lg:pl-64 print:pl-0">
        {/* faixa do alto (computador): o sino de notificações fica à direita */}
        <div className="sticky top-0 z-30 hidden h-14 border-b border-slate-200 bg-white/90 backdrop-blur lg:block print:hidden" />
        <main className="w-full px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
        {/* registra a rota para o "Voltar" do detalhe preservar a rolagem da lista */}
        <Suspense fallback={null}><RegistrarRota /></Suspense>
        <Avisos fornecedor={u.papel === "empresa"} />
      </div>
    </div>
  );
}

async function LateralComContadores({ u, atende, montarGrupos, usuario, rodape }: {
  u: Usuario;
  atende: boolean;
  montarGrupos: (aResponder: number, comunicados: number) => GrupoMenu[];
  usuario: { nome: string; papel: string };
  rodape: ReactNode;
}) {
  // conversas em que a última mensagem é do outro lado (esperando resposta) + comunicados pendentes
  const [aResponder, comunicados] = atende || u.papel === "empresa" ? await Promise.all([conversasAguardando(u), comunicadosPendentes(u)]) : [0, 0];
  return <Lateral grupos={montarGrupos(aResponder, comunicados)} usuario={usuario} rodape={rodape} />;
}
