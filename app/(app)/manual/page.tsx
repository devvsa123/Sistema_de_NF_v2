import Link from "next/link";
import type { ReactNode } from "react";
import { exigirUsuario, podeCadastrar, podeGerirUsuarios, type Usuario } from "@/lib/auth";
import { etapasAtivas, prazoReprovada } from "@/lib/fluxo";
import { Cabecalho } from "@/components/ui";

export const metadata = { title: "Manual do usuário — Tramitação de NF" };

type Papel = Usuario["papel"];
type Secao = { id: string; titulo: string; para: Papel[]; conteudo: ReactNode };

const TODOS: Papel[] = ["admin", "interno", "consulta", "empresa"];
const INTERNOS: Papel[] = ["admin", "interno", "consulta"];
const OPERADORES: Papel[] = ["admin", "interno"];

function Passos({ children }: { children: ReactNode }) {
  return <ol className="my-3 list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-slate-400">{children}</ol>;
}
function Lista({ children }: { children: ReactNode }) {
  return <ul className="my-3 list-disc space-y-1.5 pl-5 marker:text-slate-300">{children}</ul>;
}
function Dica({ children, tipo = "dica" }: { children: ReactNode; tipo?: "dica" | "atencao" }) {
  return (
    <p className={`my-4 rounded-lg border-l-4 px-4 py-3 text-sm ${tipo === "atencao" ? "border-amber-400 bg-amber-50 text-amber-900" : "border-sky-400 bg-sky-50 text-sky-900"}`}>
      <strong>{tipo === "atencao" ? "Atenção: " : "Dica: "}</strong>{children}
    </p>
  );
}
const B = ({ children }: { children: ReactNode }) => <strong className="font-semibold text-slate-900">{children}</strong>;
const Ir = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="font-medium text-marinha underline decoration-marinha/30 underline-offset-2 hover:decoration-marinha">{children}</Link>;

export default async function Manual() {
  const u = await exigirUsuario();
  const [etapas, prazoReprov] = await Promise.all([etapasAtivas(), prazoReprovada()]);
  const caminho = ["Cadastro", ...etapas.map((e) => e.nome), "Finalizada"].join(" → ");
  const reprova = etapas.filter((e) => e.permite_reprovar).map((e) => e.nome).join(", ") || "—";
  const arrecada = etapas.filter((e) => e.exige_arrecadacao).map((e) => e.nome).join(", ") || "—";
  const armazena = etapas.filter((e) => e.faz_armazenagem).map((e) => e.nome).join(", ") || "—";

  const secoes: Secao[] = [
    {
      id: "acesso", titulo: "Acesso e senha", para: TODOS, conteudo: <>
        <p>Entre com o seu <B>NIP</B> (militares e servidores) ou o <B>CNPJ da empresa</B> (fornecedores), com ou sem pontuação, e a sua senha.</p>
        <Lista>
          <li>No primeiro acesso o sistema pede uma <B>nova senha</B>, com pelo menos 8 caracteres.</li>
          <li>Para trocar a senha depois, use <B>Trocar senha</B> no rodapé do menu lateral.</li>
          <li>Depois de 5 tentativas erradas o acesso fica bloqueado por 15 minutos.</li>
          <li>Esqueceu a senha? Procure o administrador do sistema, que define uma senha provisória.</li>
          <li>A sessão expira após 12 horas. Use <B>Sair</B> ao terminar, principalmente em computadores compartilhados.</li>
        </Lista>
      </>,
    },
    {
      id: "perfis", titulo: "Perfis de acesso", para: INTERNOS, conteudo: <>
        <Lista>
          <li><B>Usuário interno</B>: tramita as NF nas etapas em que foi habilitado e consulta todas as notas. Alguns também cadastram NF ou tratam as reprovadas.</li>
          <li><B>Consulta</B>: vê todas as notas, a área Gerencial e os relatórios, sem tramitar.</li>
          <li><B>Fornecedor</B>: vê somente as NF emitidas pelo próprio CNPJ, sem observações internas.</li>
          <li><B>Administrador geral</B>: acesso total, inclusive caminho da tramitação, modelos de documentos, importação, usuários e ajustes.</li>
          <li><B>Vice-Diretor</B>: perfil Interno com a opção <B>Vice-Diretor</B> marcada no cadastro. Recebe o setor do Diretor automaticamente e, quando assina no lugar do Diretor, o documento registra que foi no impedimento dele.</li>
          <li><B>Administrador de usuários</B>: além do próprio perfil (interno ou consulta), cadastra e edita usuários e empresas. Não altera administradores nem as configurações do sistema.</li>
        </Lista>
      </>,
    },
    {
      id: "caminho", titulo: "Como a NF tramita", para: INTERNOS, conteudo: <>
        <p>Caminho atual, definido pelo administrador:</p>
        <p className="my-3 rounded-lg bg-slate-50 px-4 py-3 font-medium text-slate-800">{caminho}</p>
        <Lista>
          <li>A NF só pode ser enviada <B>uma etapa para frente</B> ou <B>devolvida uma etapa para trás</B>.</li>
          <li>Depois do <B>Controle</B>, a NF vai ao <B>Enc. Abastecimento</B> (Gestor de Bens Patrimoniais) e volta ao Controle, na etapa <B>Controle — Finalização</B>, que finaliza a NF.</li>
          <li>Em todas as etapas, a fila segue a <B>ordem de chegada</B> da NF ao depósito: a que chegou primeiro fica no topo, mesmo que tenha ficado parada em alguma etapa. A coluna <B>Chegada</B> mostra a data e o tempo total em tramitação.</li>
          <li>Cada etapa tem um <B>prazo</B> em dias. O semáforo mostra 🟢 dentro do prazo, 🟡 acima de 70% do prazo e 🔴 prazo estourado.</li>
          <li>Pode reprovar: <B>{reprova}</B>. Exige marcar “arrecadada” antes de finalizar: <B>{arrecada}</B>. Marca “armazenada”: <B>{armazena}</B>.</li>
          <li>Material <B>sob medida</B> entra direto na etapa configurada para isso e aparece destacado na fila e na pesquisa, com a etiqueta roxa <B>SOB MEDIDA</B> e a linha em lilás.</li>
          <li>Na pesquisa de notas, cada NF mostra abaixo do número se já foi <B>Arrecadada</B> (verde) ou <B>Não arrecadada</B> (laranja).</li>
          <li>Tudo fica registrado no histórico da NF com o <B>nome de quem fez, a data e a hora</B>: tramitações, observações, ID de PA, alterações de OC e sob medida, documentos emitidos, arrecadação, armazenagem e correções de itens × estoque.</li>
          <li><B>ID de PA</B>: aparece em uma coluna da fila. O Pré Recebimento informa e pode alterar enquanto a NF estiver no Pré Recebimento ou na Contagem; o Controle pode alterar a qualquer momento. Digite e tecle Enter (ou saia do campo) para salvar.</li>
          <li>A NF só sai do Pré Recebimento (e da Contagem) com o ID de PA preenchido; enquanto falta, o campo aparece em vermelho como <B>Obrigatório</B>. As NF que já tinham passado do Pré Recebimento quando a regra entrou seguem sem essa exigência.</li>
        </Lista>
      </>,
    },
    {
      id: "fila", titulo: "Minha fila: tramitar notas", para: OPERADORES, conteudo: <>
        <p>Em <Ir href="/">Minha fila</Ir> aparecem as NF paradas nas etapas em que você atua, uma aba para cada etapa, com o número de notas ao lado. As mais antigas ficam no topo.</p>
        <Passos>
          <li>Abra a aba da etapa.</li>
          <li>Marque as NF que vai movimentar (a caixa do cabeçalho marca todas). Use o filtro para achar por número, empresa ou OC.</li>
          <li>Se quiser, escreva uma <B>observação</B>; ela vai para o histórico de todas as NF marcadas.</li>
          <li>Para comentar uma NF sem tramitá-la, clique em <B>+ Observação</B> na coluna Observações da própria linha: abre uma janela para escrever e registrar.</li>
          <li>O botão <B>Comentários (n)</B> abre a janela com todos os comentários da NF (observações, devoluções, reprovações e demais registros), do mais recente para o mais antigo, com quem escreveu e quando. Dá para registrar uma nova observação na mesma janela.</li>
          <li>Clique em <B>Enviar para …</B> (próxima etapa) ou <B>← Devolver para …</B> (etapa anterior).</li>
        </Passos>
        <p>Também é possível tramitar uma NF pela própria página dela, no quadro <B>Tramitar</B>.</p>
        <Dica>Se outra pessoa movimentou a NF enquanto você estava com a tela aberta, o sistema recusa a ação e avisa. Basta atualizar a página.</Dica>
      </>,
    },
    {
      id: "reprovacao", titulo: "Reprovação e NF reprovadas", para: OPERADORES, conteudo: <>
        <Passos>
          <li>Na etapa que permite reprovar, marque as NF e clique em <B>Reprovar</B>.</li>
          <li>Informe se a reprovação foi na perícia <B>visual</B> e/ou <B>laboratorial</B> e escreva o <B>motivo</B> (obrigatório).</li>
          <li>Clique em <B>Confirmar reprovação</B>.</li>
        </Passos>
        <p>As reprovadas ficam na aba <B>Reprovadas</B>, com prazo de {prazoReprov} dias para retirada. Nela você pode:</p>
        <p className="mt-2">A coluna <B>Cx.</B> mostra o <B>total de caixas</B> de cada NF, para montar as filas de contagem: pelo padrão do estoque (CXP de cada item, como no TAV) ou, quando os itens não têm caixa-padrão, pelos volumes informados na NF (“vol. NF”). Com “+”, só parte dos itens tem caixa-padrão e o total real é maior; passe o mouse sobre o número para ver a origem. Ao lado do filtro aparece a soma das caixas da aba, ou das NF selecionadas.</p>
        <p className="mt-2">Abaixo do botão <B>Docs</B> de cada NF aparece, em vermelho, <B>só o que falta até a etapa atual</B>: os documentos obrigatórios desta etapa e das anteriores (<B>Falta anexar</B>) e as assinaturas que já deveriam existir (<B>Falta assinar</B>), como o Responsável pelo Pré-Recebimento no TAV, o Perito e o Diretor no parecer, o Fiel de Armazenagem e o Gestor no certificado da NF e a Técnica no relatório. As obrigações se acumulam: o que ficou para trás continua aparecendo nas etapas seguintes. O que é de etapas futuras não aparece aqui (veja o check-list completo na página da NF).</p>
        <Lista>
          <li><B>← Voltar para (etapa)</B>: a NF deixa de ser reprovada e volta para a etapa em que foi reprovada.</li>
          <li><B>Retirada pelo fornecedor</B>: encerra a NF.</li>
        </Lista>
      </>,
    },
    {
      id: "agendamento", titulo: "Agendamento de entrega dos fornecedores", para: TODOS, conteudo: <>
        {u.papel === "empresa" ? <>
          <p>Em <B>Agendar entrega</B>, agende cada NF antes de trazer o material ao Depósito:</p>
          <Lista>
            <li><B>+ Novo agendamento</B> → envie o <B>XML da NF-e</B> (recomendado: o arquivo .xml autorizado, com o protocolo da SEFAZ) ou o <B>PDF da DANFE</B> (gerado pelo seu sistema emissor, não digitalizado). Com o XML, os dados vêm da própria NF-e, sem erro de leitura, e o sistema monta a DANFE em PDF a partir dele.</li>
            <li>Na página do agendamento, envie o <B>laudo laboratorial</B> (PDF, emitido nos últimos meses exigidos) e as <B>etiquetas no padrão GS1</B> (as etiquetas dos itens e das caixas, conforme os itens 4 e 5 da MAR 71000/522N). O laudo e as etiquetas podem ir em <B>mais de um PDF</B>: escolha todos os arquivos de uma vez (segure Ctrl ao clicar); as etiquetas de vários PDFs são conferidas juntas, e os novos arquivos substituem os enviados antes.</li>
            <li><B>Verificação automática das etiquetas</B>: ao enviar o PDF, a ferramenta lê os códigos <B>GS1 DataMatrix</B> e <B>GS1-128</B> de cada etiqueta e confere: se os códigos são GS1 (não DataMatrix comum, Code-128 comum ou QR Code); se trazem os campos das Tabelas 6 e 7 (GTIN, NSN, fabricação, lote, OC e CODEMP; nas caixas também a quantidade e o SSCC); dígitos verificadores, datas (formato GS1 AAMMDD, sem data futura) e NSN; se a OC é a da NF; se o item e a sua caixa têm o mesmo NSN, lote e fabricação; se cada SSCC é único e não foi usado em outra entrega; e, quando o XML da NF traz o GTIN e o lote dos itens, se as etiquetas conferem com a NF. <B>Itens da NF × etiquetas</B>: o NSN (7001) de cada etiqueta de item é comparado com o <B>PI</B> dos itens da NF (os 9 últimos números do NSN são o PI): o PI escrito na NF (código, descrição ou informações do item, ou o NSN completo) ou, se não estiver, o da correlação com o catálogo do estoque. Etiqueta de um material que não é da NF, item da NF sem etiqueta e GTIN de um item com o NSN de outro são apontados; com o PI escrito na NF, impedem o envio; pela correlação com o catálogo, aparecem como aviso para o Depósito conferir. A tabela <B>Itens da NF × etiquetas</B> mostra, item a item, o que foi encontrado. <B>Etiquetas fora do padrão não são aceitas</B>: a lista dos problemas aparece na hora, é só corrigir e enviar de novo. Os <B>avisos</B> (por exemplo, item sem etiqueta de caixa) não impedem o envio. O que não dá para ler no código (tamanho da etiqueta, fonte e textos impressos) continua na conferência do Depósito. Abaixo dos problemas aparece <B>🛠️ Como resolver</B>, com um passo a passo simples para cada erro (NSN com 13 números, SSCC com 18, data no formato AAMMDD, tipo de código, GTIN da caixa etc.) e, quando vários erros vêm de uma causa só, o aviso de por onde começar.</li>
            <li>Na mesma página, em 3 passos: <B>1. Nota fiscal</B> (já lida; a OC vem da própria NF e só é pedida se a NF não trouxer), <B>2. Laudo e etiquetas</B> (os dois PDFs) e <B>3. Data e horário</B> (a data de emissão do laudo, a quantidade de volumes, se quiser, e uma janela livre). Clique em <B>Enviar agendamento ao Depósito</B>: a NF já aparece em <B>Minhas notas</B> como <B>Aguardando entrega</B>, com a data prevista. Se o Termo de Referência não exige laudo para os itens da NF, marque <B>Esta entrega não exige laudo laboratorial</B> no passo 2: o laudo deixa de ser pedido e, no passo 3, entra uma declaração a mais. Para enviar, marque as <B>declarações</B> do passo 3: entrega de acordo com a OC e o Termo de Referência, itens por caixa conforme a planilha padrão do COMRJ, etiquetas no padrão GS1 (e, sem laudo, a declaração de que ele não é exigido). Os dias mostrados são os que têm vaga para você; você pode marcar várias NF no mesmo dia e horário.</li>
            <li>Se a entrega foi combinada com o Depósito (ex.: por e-mail), o Depósito pode <B>reservar a vaga</B> para você: o aviso aparece no sino e na lista de agendamentos, e o horário reservado já vem marcado como <B>Reservado para você</B> no passo 3. Basta enviar a NF e completar os dados.</li>
            <li>O Depósito confere a NF, o laudo e as etiquetas antes da entrega. A situação muda para <B>Confirmado</B> (com o dia e o horário) ou <B>Ajustes pedidos</B>, com a explicação: corrija e clique em <B>Reenviar para conferência</B>.</li>
            <li>No dia, apresente o <B>código da entrega</B> e a NF. Você pode cancelar ou mudar o horário pela mesma página (mudar o horário de uma entrega confirmada volta para a conferência).</li>
            <li><B>Fale com o Depósito</B>: a conversa fica ao lado do agendamento (no celular, no botão <B>💬 Falar com o Depósito</B>) e em <B>Conversas com o Depósito</B>, no menu. Dúvidas, mudanças de data e avisos são tratados por ela, sem telefone; tudo fica registrado. As respostas chegam no sino.</li>
          </Lista>
        </> : <>
          <p>Os fornecedores agendam as entregas pelo sistema (substitui o formulário e a planilha). Cada fornecedor pede o acesso na tela de login (<B>Solicite o cadastro da sua empresa</B>); o pedido chega preenchido em <B>Administração → Usuários</B>, no quadro <B>Solicitações de acesso de fornecedores</B>, para aprovar ou recusar. O login é o CNPJ, com perfil Fornecedor.</p>
          <Lista>
            <li><B>Pedido</B>: o fornecedor envia o XML da NF-e (recomendado) ou o PDF da DANFE, o laudo laboratorial, as etiquetas GS1 e escolhe uma janela com vaga. O XML só é aceito se for o autorizado pela SEFAZ (protocolo com situação 100, ambiente de produção, chave válida e emitido pelo CNPJ do fornecedor); a DANFE em PDF é gerada a partir dele, e na chegada a NF é cadastrada pelo XML (marcada como “XML”). Na página do agendamento aparece “✔ XML autorizado pela SEFAZ”.</li>
            <li><B>Volumes do dia</B>: no <Ir href="/agendamentos/calendario">Calendário</Ir>, cada dia mostra 📦 o total de volumes (caixas) das NF já <B>confirmadas</B> (ao tocar no dia, também por horário); na conferência prévia, ao escolher a data, aparecem os volumes já confirmados no dia e no horário, os volumes desta NF e com quanto o dia fica se você confirmar. Os volumes de cada NF vêm do padrão de caixas do estoque ou dos volumes da NF-e; na falta, das etiquetas de caixa enviadas ou do que o fornecedor informou. O “+” indica NF sem volumes conhecidos (o total pode ser maior).</li>
            <li><B>Conferência prévia</B> (menu <B>Agendamentos</B>): abra a NF, o laudo e as etiquetas (o resultado da <B>verificação automática</B> das etiquetas aparece junto do PDF, com os dados lidos nos códigos; <B>Verificar de novo</B> relê os PDFs). Ao <B>confirmar</B> a entrega, os PDFs das etiquetas são apagados (fica o resultado da verificação); o laudo continua guardado e vai para a NF, marque o que está conforme e <B>Confirme a entrega</B> (pode trocar o dia ou encaixar numa janela lotada), <B>Peça ajustes</B> (o fornecedor corrige e reenvia) ou <B>Recuse</B>. Conferem e respondem os fornecedores: o administrador geral e quem tiver a marca <B>Atende fornecedores</B> no cadastro de usuário. As <B>declarações do fornecedor</B> aparecem na página do agendamento e no histórico; numa entrega sem laudo, a marca do laudo vira <B>Dispensa do laudo conferida</B> (confira no Termo de Referência).</li>
            <li><B>NF aguardando entrega</B>: quando o fornecedor envia o agendamento, a NF entra no sistema como <B>Aguardando entrega</B>, com a data prevista (que acompanha a confirmação ou a mudança de data). Ela não entra nas filas nem nos indicadores até chegar. Se o agendamento for cancelado, recusado ou o fornecedor não comparecer, essa NF sai do sistema. Pesquise por elas em Notas fiscais → Situação → Aguardando entrega.</li>
            <li><B>Calendário</B>: as entregas de cada dia e, no canto, os fornecedores do dia / o limite (“2/3 forn.”). <B>Toque no dia</B> (administrador geral e quem tem a marca <B>Atende fornecedores</B>) para ver as vagas de cada horário e:
              <ul className="mt-1 list-[circle] space-y-1 pl-5">
                <li><B>Bloquear o dia</B> (com o motivo: feriado, inventário, recesso) ou <B>desbloquear</B>. Ninguém agenda num dia bloqueado; as entregas já marcadas continuam.</li>
                <li><B>Bloquear só um horário</B> do dia (ex.: sexta-feira sem a tarde), no quadro daquele horário. O fornecedor deixa de vê-lo; as entregas já marcadas nele continuam. Para tirar o horário de <B>todas</B> as sextas, desative-o em <Ir href="/admin/agendamento">Admin → Agendamento</Ir>.</li>
                <li><B>Reservar vaga para um fornecedor</B>: para a entrega já combinada (ex.: por e-mail). Escolha o fornecedor (nome ou CNPJ; se o CNPJ ainda não estiver cadastrado, informe também o nome) e o horário. A vaga fica marcada no calendário em <B>tracejado roxo</B> e ocupa a vaga até o fornecedor agendar no dia. O fornecedor vê a reserva no sino e na lista de agendamentos e, ao enviar a NF, o horário reservado já vem marcado como <B>Reservado para você</B> (vale mesmo dentro da antecedência mínima). A reserva vale para <B>todas as NF do fornecedor naquele dia</B>: depois de agendar a primeira, o dia reservado continua aparecendo para as próximas NF, que podem ficar no mesmo horário. Marque <B>Dia exclusivo deste fornecedor</B> para que os outros fornecedores não vejam vagas no dia. A reserva pode ser cancelada no mesmo painel. O fornecedor vê só o dia e o horário reservados pelo <B>Depósito</B>: não vê quem reservou nem a observação, que é interna.</li>
              </ul>
            </li>
            <li><B>Atendimento</B> (menu, com o número de conversas esperando resposta): a caixa de entrada das conversas com os fornecedores, como o suporte das lojas na internet, com a conversa escolhida ao lado. A conversa também fica fixa ao lado de cada agendamento. Respondem o administrador geral e quem tem a marca <B>Atende fornecedores</B>. A conversa e o histórico do agendamento entram no <B>histórico da NF</B> que vai no pacote final do Controle. Quando a mensagem do fornecedor não precisa de resposta (ex.: “ok, obrigado”), use <B>✓ Ciente, sem responder</B>, abaixo da caixa de texto: a conversa sai de “Aguardando resposta” e do contador até o fornecedor escrever de novo (o fornecedor não vê a ciência).</li>
            <li><B>Mensagens às empresas</B> (aba do <Ir href="/comunicados">Atendimento</Ir>): o Depósito envia mensagens informativas a uma empresa, gerais ou sobre uma NF dela. Clique em <B>+ Nova mensagem</B>, escolha a empresa (a lista mostra quem está <B>sem e-mail</B>), a NF se for o caso, o assunto e o texto. A mensagem vai também por <B>e-mail automático</B> aos e-mails cadastrados da empresa; se ela não tiver e-mail, a tela avisa e a mensagem fica só na ferramenta (cadastre o e-mail e reenvie em Usuários → Controle de e-mails). A empresa vê a mensagem em <B>Mensagens do Depósito</B> e no sino, sempre como enviada pelo <B>Depósito</B>, e <B>só pode responder uma vez a cada mensagem do Depósito</B> (não consegue abrir conversas). Quando o assunto estiver resolvido, clique em <B>Encerrar conversa</B>: ela vai para <B>Arquivadas</B>, só leitura para os dois lados, e pode ser reaberta.</li>
            <li><B>Respostas prontas</B>: na conversa, abaixo das mensagens, aparecem como <B>💡 Sugestão</B> as respostas prontas que combinam com a última mensagem do fornecedor (pelas palavras-chave), e o botão <B>📋 Respostas prontas</B> abre a lista completa, com busca. Ao clicar, o texto vai para a caixa de mensagem já preenchido com os dados do agendamento (fornecedor, NF, OC, data, o primeiro dia disponível e até a lista de problemas da verificação automática das etiquetas). Revise, ajuste e clique em <B>Enviar</B> (com resposta pronta, Enter quebra a linha em vez de enviar). Quem atende os fornecedores cria e edita as respostas em <Ir href="/agendamentos/respostas">Atendimento → Respostas prontas</Ir>: título, palavras-chave, texto (com campos como <code>{"{nf}"}</code> e <code>{"{problemas_etiquetas}"}</code>) e se está ativa.</li>
            <li><B>Excluir o histórico de um agendamento</B> (só o administrador geral): no fim da página do agendamento, ou no botão <B>Excluir histórico</B> do Atendimento. Apaga o agendamento com os eventos, a conversa e os arquivos, sem volta. A NF já recebida continua no sistema, sem esse histórico (fica só o registro de que foi excluído); a NF que ainda estava “Aguardando entrega” sai junto.</li>
            <li><B>Chegada</B>: na Minha fila, a primeira aba é <B>Agendadas</B> (aparece para o Pré-Recebimento, quem cadastra NF e quem atende fornecedores). Nela estão as NF com entrega confirmada, separadas pelo <B>dia em que chegam</B> (hoje em verde; as que já passaram da data, em vermelho, no alto), com o horário, o fornecedor, a NF (número, série, emissão), a OC, os itens (clique para ver), o valor, a <B>quantidade de caixas</B> e a situação das etiquetas. Os atalhos no topo mostram quantas NF e caixas chegam em cada dia. Quando o fornecedor chegar, marque a NF (ou o dia inteiro) e clique em <B>Confirmar recebimento → Pré Recebimento</B>: a NF entra no Pré Recebimento (a data de chegada ao depósito é a da confirmação), com a NF e todos os laudos enviados nos documentos (as etiquetas já foram conferidas e não ficam guardadas; o resumo da verificação vai para o histórico da NF), e segue o trâmite de sempre (conferência, TAV e assinaturas). Se o fornecedor não vier, use <B>Não compareceu</B>. Caixas: pelo padrão do estoque (CXP) ou pelos volumes da NF; sem isso, pelas etiquetas de caixa ou pelo que o fornecedor informou (“+”: parte dos itens sem caixa-padrão; passe o mouse para ver a origem).</li>
            {u.papel === "admin" && <li><B>Administração → Agendamento (horários)</B>: as janelas de recebimento por dia da semana, <B>quantos fornecedores</B> cabem em cada uma (a vaga é por fornecedor: cada um entrega quantas NF quiser no seu horário; o limite inicial é 3 por dia, 2 de manhã e 1 à tarde, e o fornecedor não vê esses números, só os dias e horários com vaga), a antecedência mínima em <B>dias úteis</B> (sem sábado, domingo e os dias bloqueados; com 2, um pedido feito na quinta só pode marcar a partir de terça, pois sexta e segunda ficam para a conferência), até quantos dias à frente se pode agendar, a validade do laudo e os dias sem recebimento (feriados, inventário).</li>}
          </Lista>
        </>}
      </>,
    },
    {
      id: "documentos", titulo: "Documentos da NF e assinaturas", para: ["admin", "interno"], conteudo: <>
        <p>Na página de cada NF, o quadro <B>Documentos da NF</B> guarda a NF, a OC, os laudos do fornecedor e os documentos assinados de cada etapa (TAV, Check-list, relatório de ensaio, Parecer da Divisão Técnica…), no lugar da pasta da rede.</p>
        <Passos>
          <li>Gere e assine o documento como de costume (gov.br ou token A3).</li>
          <li>Na NF, escolha o <B>tipo do documento</B>, selecione o arquivo e clique em <B>Anexar à NF</B>. Dá para enviar vários arquivos do mesmo tipo de uma vez, de até 25 MB cada: arquivos grandes (como laudos escaneados) sobem em partes, com o andamento mostrado ao lado do botão.</li>
        </Passos>
        <p className="mt-2">No quadro <B>Documentos da NF</B>, o <B>Check-list de documentos e assinaturas</B> mostra, etapa por etapa, os documentos obrigatórios (✔ entregue, ✖ falta; a etapa atual fica destacada e o que ficou para trás aparece como “ficou pendente”) e, em cada documento anexado, as assinaturas que ainda faltam (ex.: “Faltam as assinaturas: Fiel de Armazenagem, Gestor de Bens Patrimoniais”, ou “Falta a assinatura: Diretor” no parecer).</p>
        <Dica><B>Retirar a obrigatoriedade durante o trâmite (administrador geral)</B>: no mesmo check-list, o link <B>Administrador geral: retirar a obrigatoriedade de documentos ou assinaturas desta NF</B> lista os documentos obrigatórios ainda não anexados (de qualquer etapa, inclusive das próximas) e as assinaturas pendentes. Marque o que deixa de ser exigido, escreva o motivo e clique em <B>Retirar obrigatoriedade</B>. Vale só para aquela NF: ela pode seguir para a próxima etapa sem o documento, a Minha fila deixa de apontá-lo e o pacote final não o cobra. No check-list o documento aparece riscado, como <B>dispensado</B>, e o quadro <B>Dispensado pelo administrador geral nesta NF</B> mostra quem dispensou, quando e o motivo, com a opção <B>desfazer</B>. Tudo fica no histórico da NF.</Dica>
        <Dica><B>Modalidade da NF sob medida</B>: quando a NF sob medida chega, o <B>Controle</B> (ou o administrador geral) escolhe, no quadro da fila do Controle ou no check-list da página da NF: <B>“Tramitar o certificado para assinaturas”</B> (o certificado passa por todos, na ordem abaixo) ou <B>“Certificado já assinado”</B> (a NF já tem as assinaturas da Estocagem e da Perícia; só faltam <B>Fiel de Suprimentos → Gestor de Bens Patrimoniais</B>, e as outras duas deixam de ser cobradas no check-list e no pacote final). Enquanto não houver escolha, a NF não vai para ninguém assinar e o Controle vê o aviso “aguardando a modalidade” (e um ✍ na aba). A modalidade pode ser alterada pelo link <B>alterar</B> e fica no histórico.</Dica>
        <Dica><B>Certificado das NF sob medida</B>: a NF fica no Controle e o certificado passa de setor em setor, <B>na ordem</B> Estocagem (Fiel de Armazenagem) → Perícia (Perito) → Controle (Fiel de Suprimentos) → Enc. Abastecimento (Gestor de Bens Patrimoniais); na NF de serviço, só a Estocagem. Quem está na vez vê a NF no quadro <B>“NF sob medida aguardando a sua assinatura”</B>, no topo da fila (e um ✍ na aba do setor); depois de assinar, a NF sai dali e aparece para o próximo. O sistema não deixa assinar fora da ordem. O <B>Controle</B> vê sempre o andamento de todas, com quem já assinou e de quem é a vez, para poder cobrar.</Dica>
        <Dica><B>Prioridades do administrador</B>: o administrador geral, na página de qualquer NF em trâmite, marca <B>de uma vez tudo o que falta</B>: documentos e assinaturas (campos vazios dos PDFs ou uma assinatura a mais no documento, ex.: o Diretor no relatório), cada item com o setor que resolve (o sistema já sugere: a etapa do campo de assinatura ou a etapa que exige o documento), e uma observação opcional. A NF <B>continua na etapa em que está</B>, mas <B>fica travada: enquanto houver pendência aberta, o setor atual não tramita a NF</B> (só o administrador geral); na fila ela aparece com a etiqueta “⚡ pendência(s) do admin · travada”. Enquanto um pedido de <B>documento</B> estiver aberto, o setor pedido volta a poder cuidar dos documentos dele nessa NF mesmo com ela em outra etapa: <B>anexar</B>, <B>substituir</B> (remover o anterior, mesmo enviado por outra pessoa) e <B>emitir de novo</B> (ex.: TAV e Check-list pelo Pré-Recebimento). Valem o documento pedido e os que a etapa do setor exige; a página da NF mostra o aviso “Pedido do administrador para o seu setor”. Cada pedido aparece no topo da fila do setor, no quadro <B>“⚡ Prioridades do administrador”</B> (e um ⚡ na aba), com o botão Assinar ou Anexar documento. Cada pedido sai sozinho quando o documento é anexado ou a assinatura é feita (assinatura a mais: quando alguém do setor pedido assina), ou pode ser cancelado pelo administrador; resolvidos todos, a NF volta a tramitar normalmente. Tudo fica no histórico da NF.</Dica>
        <Dica><B>Ordem das assinaturas pedidas</B>: as assinaturas pedidas num mesmo documento seguem a ordem do trâmite. No <B>certificado da NF</B>: Estocagem (Fiel de Armazenagem) → Perícia (Perito) → Controle (Fiel de Suprimentos) → Gestor de Bens Patrimoniais. Nos <B>demais documentos</B>, a ordem das etapas no trâmite geral: no Relatório, Perito → Encarregado da Técnica; no Parecer, Perito → Encarregado da Técnica → Diretor. Cada setor só vê o pedido na fila quando chega a sua vez (na página da NF aparece “⏳ aguardando …”), e o sistema não deixa assinar o documento fora da ordem enquanto houver pedido aberto nele. Se o administrador pede, por exemplo, só a assinatura do Diretor no Parecer, as assinaturas que faltam antes dele (Perito e Encarregado) entram junto no pedido.</Dica>
        <Dica><B>NF sob medida</B>: o material é entregue direto ao usuário e só a parte burocrática passa pelo Depósito. Por isso <B>TAV, Check-list da Contagem, Relatório e Parecer não são obrigatórios</B> nessas NF: não bloqueiam a tramitação, não aparecem como pendentes na fila nem no check-list e não cobram assinatura no pacote final. Eles podem ser anexados normalmente, se for o caso.</Dica>
        <Lista>
          <li>O sistema confere a assinatura digital do PDF e mostra quem assinou, quando e se foi pelo <B>gov.br</B> ou por <B>certificado ICP-Brasil (token)</B>. Se o arquivo foi alterado depois de assinado, a assinatura aparece como inválida.</li>
          <li>Documentos marcados como “assinados” (TAV, Check-list, relatório de ensaio, Parecer da Divisão Técnica) só são aceitos com assinatura digital íntegra.</li>
          <li>Se a etapa exige um documento, ele aparece em <B>Para sair de…</B> e a NF só avança depois de anexado. Na fila, o botão <B>Docs</B> fica vermelho com “!” enquanto falta algo.</li>
          <li>Cada envio e cada remoção (com o motivo) ficam no histórico, com nome, data e hora. Só quem enviou ou o administrador pode remover.</li>
          <li>O administrador define os tipos e os documentos obrigatórios por etapa em <B>Administração → Documentos da NF</B>.</li>
        </Lista>
      </>,
    },
    {
      id: "assinar-token", titulo: "Assinar com o token pelo sistema (Assinador SERPRO)", para: ["admin", "interno"], conteudo: <>
        <p>O TAV e o Check-list podem ser assinados com o token direto pelo sistema, usando o <B>Assinador SERPRO</B> (programa oficial do governo) instalado no computador. A assinatura entra no campo certo do documento e o PDF assinado já fica na NF.</p>
        <Passos>
          <li>Uma vez por computador: instale o Assinador SERPRO (<a href="https://tutorial.assinadorserpro.estaleiro.serpro.gov.br/html/demo_3.html" target="_blank" rel="noopener" className="font-medium text-marinha underline">tutorial do SERPRO</a>) e deixe-o aberto.</li>
          <li>Clique em <B>Assinar com token</B> no TAV ou no Check-list.</li>
          <li>Se o navegador perguntar sobre acesso à <B>rede local</B>, clique em <B>Permitir</B>.</li>
          <li>Escolha o campo da sua assinatura (o sistema já sugere o primeiro em aberto) e clique em <B>Assinar com o token</B>.</li>
          <li>Na janela do Assinador SERPRO (pode abrir atrás do navegador), escolha o certificado do token e digite o PIN.</li>
        </Passos>
        <Lista>
          <li>O sistema confere a assinatura e anexa o documento em <B>Documentos da NF</B>. Quem assina depois recebe a versão já assinada e assina o campo que falta.</li>
          <li>Se aparecer “Não foi possível falar com o Assinador SERPRO”, confira se ele está aberto e se o navegador foi autorizado (<a href="https://tutorial.assinadorserpro.estaleiro.serpro.gov.br/html/demo_53.html" target="_blank" rel="noopener" className="font-medium text-marinha underline">passo a passo</a>).</li>
          <li>Continua valendo o caminho manual: baixar o PDF, assinar no Adobe e anexar na NF.</li>
        </Lista>
      </>,
    },
    {
      id: "parecer", titulo: "Parecer da Divisão Técnica e reprovação", para: ["admin", "interno"], conteudo: <>
        <p>A Perícia preenche o resultado no sistema e ele gera o <B>Parecer da Divisão Técnica em PDF</B>, com <B>número automático</B> (0001/2026, 0002/2026…), e o anexa na NF, com três campos de assinatura: <B>Perito Avaliador</B>, <B>Encarregado da Divisão Técnica</B> e <B>Diretor</B>.</p>
        <Passos>
          <li><B>Resultado por item</B>: no formulário do parecer, o perito marca cada item da NF como <B>Aprovado</B> ou <B>Reprovado</B>, com a observação (a justificativa é obrigatória para o item reprovado). O PDF do parecer traz a tabela <B>Resultado por item</B> com o resultado e a justificativa de cada item. Se todos os itens forem reprovados, a NF inteira é reprovada; se só parte for reprovada, é uma <B>reprovação parcial</B>.</li>
          <li><B>Perito</B>: emite o parecer e assina o campo do perito (botão <B>Docs</B> → marque o parecer → campo Perito Avaliador). Se o resultado for <B>Reprovado</B>, a NF segue o trâmite com a etiqueta vermelha <B>REPROVADA NA PERÍCIA</B>.</li>
          <li><B>Encarregado da Divisão Técnica</B>: marca o parecer (e, se quiser, o relatório de ensaio junto), escolhe Aprovado / Reprovado / Aprovado por Decisão Gerencial, escreve as observações e assina. A NF segue sozinha para o Diretor.</li>
          <li><B>Diretor</B>: escolhe Arrecadar / Não Arrecadar / Arrecadar Parcialmente e assina. <B>Arrecadar</B> ou <B>Parcialmente</B>: a NF segue para a Contagem. <B>Não Arrecadar</B> (mantém a reprovação): a NF inteira vai para Reprovadas. Com reprovação parcial no parecer, <B>Arrecadar Parcialmente</B> separa os itens reprovados num registro da mesma NF com a situação <B>Reprovada</B> (aguardando a retirada pelo fornecedor, com a etiqueta REPROVADA PARCIALMENTE) e a NF segue para a Contagem como <B>NF PARCIAL</B>, só com os itens aprovados e o valor deles. O botão <B>Reprovar</B> da NF também oferece as duas opções: reprovar só os itens reprovados no parecer ou a NF inteira. As duas partes mostram os itens reprovados com a justificativa do perito e o link uma para a outra.</li>
        </Passos>
        <Lista>
          <li>Somente o Diretor reprova a NF. A Perícia e a Técnica indicam a reprovação no parecer.</li>
          <li><B>Vice-Diretor</B>: na ausência do Diretor, o Vice-Diretor assina o campo do Diretor e decide da mesma forma. O selo da assinatura, o nome impresso abaixo do quadro e o histórico da NF saem como <B>“Vice-Diretor, no impedimento do Diretor”</B>. O nome e o posto dele ficam em Administração → Modelos de documentos (campos do Vice-Diretor); sem nome cadastrado, vale o nome do certificado.</li>
          <li>A decisão e as observações ficam gravadas dentro da assinatura digital (não podem ser alteradas depois) e no histórico da NF.</li>
          <li>Se o parecer for refeito, ele mantém o mesmo número e a versão anterior é substituída (fica guardada).</li>
        </Lista>
      </>,
    },
    {
      id: "documentos-processo", titulo: "Documentos do processo: ver e assinar vários de uma vez", para: ["admin", "interno"], conteudo: <>
        <p>O botão <B>Docs</B> na fila (ou <B>Ver e assinar documentos</B> na página da NF) abre todos os documentos da NF num só lugar: a lista à esquerda e o documento, página a página, à direita.</p>
        <Passos>
          <li>Clique num documento da lista para vê-lo. Use <B>Abrir em nova aba</B> ou <B>Baixar</B> se preferir.</li>
          <li>Para assinar, marque os documentos (pode marcar vários, ex.: o parecer e o relatório de ensaio).</li>
          <li>Se o documento tem campo de assinatura (TAV, Check-list, NF com certificado), escolha o seu campo; o sistema já sugere o do seu setor.</li>
          <li>Se não tem (relatórios e pareceres feitos no Word), clique na página, à direita, no lugar onde a sua assinatura deve ficar.</li>
          <li>Clique em <B>Assinar … documento(s) com o token</B> e confirme no Assinador SERPRO. As assinaturas que já existiam no documento continuam válidas.</li>
        </Passos>
        <Lista>
          <li><B>NF e Certificado de Recebimento de Bens</B>: ao anexar o PDF da NF, o sistema acrescenta automaticamente o certificado (código OM, contas e ND fixos), com campos para o fiel de armazenagem, o perito, o fiel de suprimentos e o gestor de bens patrimoniais. Se o PDF já tiver um certificado ou já estiver assinado, nada é acrescentado. Em <B>NF de serviço</B>, entra o <B>Certificado de Prestação de Serviços</B>, com um único campo de assinatura, da Estocagem.</li>
          <li>Cada assinatura gera uma nova versão do documento; a anterior fica guardada e tudo vai para o histórico.</li>
        </Lista>
      </>,
    },
    {
      id: "notificacoes", titulo: "Notificações (o sino)", para: TODOS, conteudo: <>
        <p>No alto da tela, à direita, fica o <B>sino</B>. O número em vermelho é o total de notificações pendentes; clique para ver o resumo e abrir cada uma.</p>
        <Lista>
          {u.papel !== "empresa" && <li><B>Mensagens em que você foi marcado</B> e ainda não deu ciente.</li>}
          {(u.papel === "admin" || u.gerencia_usuarios) && <li><B>Pedidos de acesso de fornecedores</B> aguardando aprovação (saem quando você aprova ou recusa).</li>}
          {u.papel !== "empresa" && <li>Para quem confere agendamentos: <B>agendamentos aguardando conferência</B> e <B>mensagens novas de fornecedores</B> (saem quando você confere ou abre o agendamento).</li>}
          {u.papel === "empresa" && <li><B>Novidades do Depósito nos seus agendamentos</B>: mensagens, confirmação da data, ajustes pedidos ou recusa (saem quando você abre o agendamento).</li>}
        </Lista>
        <p className="mt-2">Quando chega algo novo, o aviso também abre em destaque no meio da tela (com um bipe) e o título da aba pisca. “Ver depois” fecha o aviso; o sino continua mostrando o que falta.</p>
      </>,
    },
    {
      id: "mensagens", titulo: "Mensagens: marcar pessoas e setores", para: ["admin", "interno"], conteudo: <>
        <p>Para tratar problemas, erros e dúvidas de uma NF sem telefonema nem deslocamento, escreva uma observação e <B>marque</B> a pessoa ou o setor. Tudo fica registrado no histórico da NF.</p>
        <Passos>
          <li>Na fila, clique em <B>+ Observação</B> na linha da NF (ou use <B>Nova observação</B> na página da NF).</li>
          <li>Escreva a mensagem e, no campo <B>@ Marcar pessoa ou setor</B>, digite parte do nome e escolha. Pode marcar várias pessoas e setores.</li>
          <li>Clique em <B>Registrar</B>. Marcando um setor, todos os usuários dele são avisados.</li>
        </Passos>
        <Lista>
          <li>Quem foi marcado vê uma <B>janela vermelha em destaque</B> ao entrar no sistema. Se já estiver usando, ela aparece em até 20 segundos, com um aviso sonoro, e o título da aba pisca.</li>
          <li>Na janela: <B>Ciente</B> (registra no histórico que você leu), <B>Responder</B> (já marca quem escreveu) ou <B>Abrir NF</B>. <B>Ver depois</B> deixa um botão vermelho no canto da tela até você dar ciente.</li>
          <li>Em <B>Mensagens</B>, no menu, ficam as recebidas (pendentes em destaque) e as enviadas, com quem já deu ciente e quem ainda falta.</li>
          <li>No histórico e na janela de comentários, as mensagens marcadas mostram <B>Para: @…</B>, e o ciente aparece com nome, data e hora.</li>
        </Lista>
      </>,
    },
    {
      id: "docs-recebimento", titulo: "TAV e Check-list da Contagem", para: ["admin", "interno"], conteudo: <>
        <p>O <B>Recebimento</B> (e o administrador geral) emite o TAV (Termo de Abertura de Volumes) e o Check-list da Contagem enquanto a NF está em <B>Pré Recebimento</B> ou <B>Contagem</B>, pelo botão <B>TAV / Check-list</B> ao lado da NF na fila ou pelos botões <B>Emitir TAV</B> e <B>Emitir Check-list</B> na página da NF.</p>
        <Passos>
          <li>O <B>número do TAV</B> é gerado automaticamente, em sequência única por ano, no formato <B>0001/2026</B>. Reemitir o TAV da mesma NF mantém o número dela. Confira a data do recebimento e o <B>ID do PA</B>, que é <B>obrigatório</B> para emitir o TAV (se já foi lançado na fila, ele vem preenchido).</li>
          <li>Responda SIM ou NÃO às perguntas do TAV.</li>
          <li>A pergunta 1 (<B>Quantidade de volumes entregues em conformidade com a nota fiscal?</B>) vem sempre sem resposta e é obrigatória. Se for <B>NÃO</B>, aparece a lista dos itens com os volumes esperados: informe quantos volumes de cada item chegaram. Nesse caso a <B>observação é obrigatória</B>. Volumes a menor marcam a NF como <B>NF Parcial</B>, e a tabela sai no PDF do TAV.</li>
          <li>No <B>Check-list da Contagem</B> o sistema lista os itens recebidos com o <B>PI</B> do estoque. Se algum PI estiver “a verificar” ou sem correlação, ele precisa ser <B>confirmado</B> ali mesmo antes de seguir. Marque como a conferência foi feita (<B>contagem manual</B> ou <B>pesagem</B>): a opção vem sempre desmarcada e os campos dos itens ficam bloqueados até a escolha; essa resposta vai para o Check-list emitido. Depois, para cada item: se foi por <B>contagem manual</B>, informe a <B>quantidade contada</B> (a diferença para a NF aparece na hora e vai para o documento); se foi por <B>pesagem</B>, informe o <B>peso dos volumes já sem a tara da caixa</B> e se houve <B>discrepância</B>, com a quantidade <B>a maior</B> ou <B>a menor</B>. A observação geral é opcional.</li>
          <li>Os dois documentos são emitidos separadamente, cada um com o seu botão: <B>Emitir TAV</B> no Pré Recebimento e, depois, <B>Emitir Check-list</B> na Contagem. O Check-list usa o número, a data e a identificação do último TAV da NF, por isso só fica disponível depois do TAV.</li>
        </Passos>
        <Dica>Para conferir a carga na chegada, o <B>Pré Recebimento</B> pode usar <B>Imprimir minuta do TAV</B> (na página da NF, na tela do TAV ou no botão <B>Minuta TAV</B> da fila). A minuta sai com os dados da NF e a relação de itens com PI e caixas, marcada como MINUTA, sem número e sem campo de assinatura: não é registrada, não consome número de TAV e não pode ser anexada à NF. Depois do recebimento, preencha e emita o TAV normalmente.</Dica>
        <Dica tipo="atencao"><B>NF Parcial</B> (etiqueta laranja na fila, na pesquisa e na NF): a NF recebida a menor, pelos volumes do TAV ou pela quantidade contada no Check-list. A marcação acompanha sempre o último TAV e o último Check-list: se forem reemitidos sem itens a menor, ela sai. Cada mudança fica no histórico da NF.</Dica>
        <Lista>
          <li>Os documentos ficam registrados no histórico da NF e podem ser baixados de novo na página da nota.</li>
          <li>Para corrigir, emita novamente: o formulário já vem preenchido com o registro anterior.</li>
          <li>O TAV e o Check-list saem <B>direto em PDF</B>, prontos para assinar: abra no Adobe, clique no <B>campo de assinatura</B> (cada responsável tem o seu, no lugar certo) e assine com o token. Depois anexe o PDF assinado em <B>Documentos da NF</B>: o sistema reconhece sozinho que é o TAV ou o Check-list desta NF e recusa o arquivo se ele for de outra NF. A versão editável (.odt) continua disponível.</li>
          <li>O TAV sai com a <B>Relação de itens para contagem</B>: cada item da NF (ou cada tamanho da grade) com o PI e a descrição do estoque, a quantidade, o CXP e o plano de caixas (cheias, fracionada e total), além das colunas em branco <B>Qtd. contada</B> e <B>Cx. contadas</B>. Basta imprimir o TAV para fazer a contagem.</li>
          <li>A relação é montada no momento do download, com a correlação atual: se um item for corrigido no quadro <B>Itens × estoque</B>, baixe o TAV de novo. Linhas sem correlação ou sem CXP vêm marcadas para conferência.</li>
          <li>A assinatura de <B>Responsável pelo pré-recebimento</B> sai com o nome de <B>quem baixou/imprimiu</B> o TAV, que responde pelo pré-recebimento da NF.</li>
        </Lista>
      </>,
    },
    {
      id: "estoque", titulo: "Itens × estoque (WMS) e plano de caixas", para: ["admin", "interno", "consulta"], conteudo: <>
        <p>Na página de cada NF com itens (XML ou PDF), no quadro <B>Itens</B>, o botão <B>Itens × estoque (PI)</B> mostra a tabela que liga cada item da nota ao item do estoque e calcula as caixas pelo padrão de caixa (<B>CXP</B>) do WMS.</p>
        <Lista>
          <li>Exemplo: 101 unidades com CXP 20 = <B>5 caixas cheias + 1 fracionada com 1 unidade</B> = 6 caixas.</li>
          <li>Na fila, o botão <B>Itens</B> ao lado do número da NF abre os itens já ligados ao estoque, com CXP e caixas, sem sair da fila.</li>
          <li><B>PI na nota</B>: o fornecedor informou o PI. <B>Confirmada</B>: alguém já confirmou essa correlação para o fornecedor. <B>Automática</B>: a descrição bate com segurança. <B>Verificar</B>: a correlação é provável, confira. <B>Sem correlação</B>: nenhum item do estoque corresponde.</li>
          <li>Para corrigir, use <B>Escolher item do estoque</B>, <B>Confirmar ou trocar</B> ou <B>Trocar</B>: escolha uma sugestão, pesquise no catálogo ou digite o PI. A escolha vale para as próximas NF do mesmo fornecedor.</li>
          <li><B>PI fora da planilha do estoque</B> (item com saldo zerado, que por isso não vem na planilha do WMS): no mesmo quadro, abra <B>PI fora da planilha do estoque? Cadastrar à mão</B>, informe o <B>PI</B>, a <B>descrição</B> e a <B>CXP</B> (unidades por caixa) e clique em <B>Cadastrar e ligar</B>. O PI entra no catálogo do sistema e o item da NF já fica ligado a ele; na coluna CXP aparece “manual”. Se a planilha passar a trazer o PI com CXP, vale a da planilha. O administrador geral vê, corrige e remove esses itens em <B>Administração › Estoque (WMS)</B>, seção <B>Itens cadastrados à mão</B>.</li>
          <li>O total de caixas pelo padrão aparece ao lado dos volumes declarados na NF, para ajudar na contagem.</li>
          <li>Quando o fornecedor informa a <B>grade de tamanhos</B> no item (ex.: “GRADE (36/05) (50/01) (54/02)” = 5 peças tamanho 36, 1 tamanho 50 e 2 tamanho 54), o item é <B>quebrado por tamanho</B>: cada tamanho ganha o seu PI e o seu cálculo de caixas, e o sistema avisa se a soma da grade não bater com a quantidade da nota.</li>
        </Lista>
        <p className="mt-3 font-semibold text-slate-900">Alocação no WMS (ID de PA e UZ)</p>
        <Lista>
          <li>O <B>ID de PA</B> é preenchido pelo TAV e pode ser informado ou corrigido no quadro <B>Alocação no WMS</B> da NF. Também dá para pesquisar a NF pelo ID de PA.</li>
          <li>Quando a planilha de alocação das UZ estiver disponível e a exigência estiver ligada, a estocagem só consegue marcar a NF como armazenada depois que todas as UZ do ID de PA saírem da LOC virtual (REC).</li>
        </Lista>
      </>,
    },
    {
      id: "laudo", titulo: "Emitir o Parecer da Divisão Técnica", para: ["admin", "interno"], conteudo: <>
        <p>Somente os usuários da <B>Perícia</B> (e o administrador geral) emitem o parecer, pelo botão <B>Parecer</B> ao lado da NF na fila da Perícia, ou por <B>Emitir Parecer da Divisão Técnica</B> na página da NF.</p>
        <Dica><B>Amostragem para a perícia</B>: na página da NF (aberta para a Perícia quando a NF está na etapa dela) e na tela do parecer, o sistema mostra quantas unidades periciar em cada item, pela Tabela 1 da MAR 71000/021D (ABNT NBR 5426, nível I, inspeção simples normal). Os tamanhos do mesmo item formam um lote; a amostra é distribuída entre os tamanhos pela participação de cada um (decimais desprezados, mínimo de 1). Itens <B>PED</B> (conjunto camuflado multipropósito, conjunto operativo) têm a amostra <B>dobrada</B>. Ac/Re: número de peças com defeito para aceitar/rejeitar. A mesma tabela sai no <B>PDF do Parecer</B>, calculada no momento da emissão.</Dica>
        <Passos>
          <li>Marque o resultado da perícia visual, se as medidas comuns e básicas foram aferidas e as observações.</li>
          <li>Marque o resultado da perícia laboratorial (ou “Não se aplica”) e, se for o caso, o ofício e as datas de envio e recebimento.</li>
          <li>Clique em <B>Emitir Parecer da Divisão Técnica</B>. O número do parecer é gerado automaticamente e o PDF é anexado na NF, pronto para assinar.</li>
        </Passos>
        <Lista>
          <li>Para corrigir, refaça o parecer: o formulário já vem preenchido com o anterior e o número é mantido.</li>
          <li>A versão Word (.docx) continua disponível para consulta.</li>
        </Lista>
      </>,
    },
    {
      id: "pacote-final", titulo: "Pacote final e finalização da NF", para: ["admin", "interno"], conteudo: <>
        <p>Na última etapa (<B>Controle — Finalização</B>), o quadro <B>Pacote final da NF</B> aparece na página da NF. Com a exigência ligada (Administração → Documentos da NF → <B>Pacote final obrigatório</B>), a NF só é finalizada depois que o pacote é baixado e conferido. Com ela desligada (trâmite antigo, NF sem documentos no sistema), a NF finaliza como antes e o pacote fica opcional; os arquivos só são excluídos se o pacote tiver sido baixado e conferido.</p>
        <Dica><B>Dispensar pendência (administrador geral)</B>: quando uma pendência em vermelho já foi resolvida fora do sistema (ex.: o Gestor de Bens Patrimoniais assinou pelo gov.br e o sistema não reconheceu o campo dele no certificado), o administrador geral marca a pendência no quadro <B>Resolva antes de baixar o pacote</B>, escreve o motivo e clica em <B>Dispensar pendência</B>. Ela sai do pacote, do check-list e da Minha fila, e o pacote pode ser baixado. A dispensa e o motivo ficam no histórico da NF (que vai no pacote) e aparecem no quadro, com a opção <B>desfazer</B>. Vale para a pendência como estava: se o documento for trocado, a pendência nova volta a aparecer. Não dá para dispensar a falta do próprio arquivo.</Dica>
        <Passos>
          <li>O sistema confere os documentos: todos os campos de assinatura precisam estar assinados, as assinaturas precisam conferir com os arquivos e os documentos obrigatórios precisam estar anexados. O que faltar aparece em vermelho.</li>
          <li>Clique em <B>Baixar pacote</B>: vem um arquivo ZIP com uma pasta da NF contendo todos os documentos assinados, o <B>Histórico da NF</B> em PDF (identificação, itens, toda a tramitação com datas e usuários, e os documentos com as assinaturas e o código SHA-256 de cada arquivo) e uma lista de conferência. Cada arquivo é conferido automaticamente com o código registrado no sistema.</li>
          <li>Abra o ZIP no computador, confira os documentos, guarde o pacote para os autos do processo de pagamento, marque a confirmação e clique em <B>Confirmar conferência</B>.</li>
          <li>Clique em <B>Finalizar NF</B> (ou finalize pela fila). Na finalização, os <B>arquivos</B> dos documentos são excluídos do sistema; o histórico, os dados da NF e o registro de quem assinou continuam no sistema.</li>
        </Passos>
        <Dica><B>NF do trâmite antigo</B> (documentos nas pastas da rede): o administrador geral pode selecionar as NF na fila e usar <B>Finalizar (trâmite antigo)</B>. A finalização não exige documentos, assinaturas nem pacote final e não exclui arquivos; a observação digitada ao lado vira o motivo no histórico (sem ela, fica “Documentos arquivados nas pastas da rede.”).</Dica>
        <Dica tipo="atencao">Se algum documento mudar depois da conferência (nova assinatura, documento novo ou removido), é preciso baixar e conferir o pacote de novo. Depois de finalizada, os arquivos só existem no pacote baixado.</Dica>
      </>,
    },
    {
      id: "arrecadacao", titulo: "Arrecadação e armazenagem", para: OPERADORES, conteudo: <>
        <Lista>
          <li>Na etapa <B>{arrecada}</B>, use <B>Marcar como arrecadada</B> antes de finalizar. Sem isso, o botão de avançar não aparece.</li>
          <li>As NF arrecadadas e ainda não armazenadas aparecem na aba <B>Para armazenar</B> de quem atua em <B>{armazena}</B>. Marque-as e clique em <B>Marcar como armazenada</B>.</li>
        </Lista>
      </>,
    },
    {
      id: "mapas", titulo: "Mapas de devolução", para: ["admin", "interno", "consulta"], conteudo: <>
        <p>Os <B>Mapas de devolução</B> (devoluções de material dos CAM) têm trâmite próprio, separado das NF: seguem o mesmo caminho de etapas, mas <B>sem a exigência de documentos</B>, ID de PA, assinaturas e pacote final (a arrecadação e a armazenagem continuam valendo).</p>
        <Lista>
          <li><B>Cadastrar</B>: menu <Ir href="/mapas/novo">Cadastrar mapa</Ir> (número do mapa, CAM que devolveu, data e observação; o PDF do mapa é opcional). É diferente do Cadastrar NF.</li>
          <li><B>Tramitar</B>: em <B>Minha fila</B>, use o botão discreto <B>NF | Mapas de devolução</B> no alto da página para trocar de trâmite. O número ao lado de “Mapas de devolução” mostra quantos mapas esperam nas suas etapas.</li>
          <li><B>Consultar</B>: <Ir href="/mapas">Mapas de devolução</Ir> lista os mapas em trâmite e concluídos. Os mapas não aparecem na pesquisa de NF nem no Gerencial e não entram nos indicadores das NF; no Relatório mensal têm uma seção própria (Acompanhamento de Mapas de devolução).</li>
          <li><B>Administrador geral</B>: na fila de NF, selecione os registros que são mapas e use <B>É Mapa de devolução</B> (eles mantêm a etapa e o histórico). Na fila de mapas, <B>É NF</B> faz o caminho de volta.</li>
        </Lista>
      </>,
    },
    {
      id: "cadastro", titulo: "Cadastrar notas fiscais", para: ["admin", "interno"], conteudo: <>
        <p>Em <Ir href="/notas/nova">Cadastrar NF</Ir>, arraste um ou vários arquivos. O sistema lê emitente, valor, itens, empenho e OC automaticamente e mostra uma prévia antes de gravar.</p>
        <p className="mt-3 font-semibold text-slate-900">Com o PDF da DANFE (forma padrão)</p>
        <Passos>
          <li>Baixe a DANFE em PDF pela chave de acesso e arraste o PDF na tela de cadastro (pode enviar vários de uma vez).</li>
          <li>O sistema lê emitente, itens (com CFOP), totais, OC e empenho, e confere tudo com a chave de acesso (CNPJ, número e série) e a soma dos itens com o total. Se algo não bater, o PDF é recusado.</li>
          <li>Na prévia aparece se a NF é de <B>Material</B> ou de <B>Serviço</B>. Ao cadastrar, o próprio PDF já fica anexado como documento da NF, com o certificado correspondente como <B>última página</B>, pronto para as assinaturas.</li>
        </Passos>
        <Dica tipo="atencao">A DANFE precisa ter texto (a gerada pela chave de acesso tem). DANFE escaneada ou foto não dá para ler: use o cadastro manual.</Dica>
        <p className="mt-3 font-semibold text-slate-900">Sem o PDF pela chave: cadastro manual com a NF digitalizada</p>
        <p>Se não conseguir a DANFE pela chave de acesso, use <B>Cadastrar manualmente com a NF digitalizada</B>: preencha número, valor, CNPJ, empresa e OC, escolha se é de material ou serviço e <B>anexe a NF digitalizada (PDF)</B>, que é obrigatória. O sistema acrescenta o certificado como última página e anexa na NF para as assinaturas. Sem os itens da NF, o TAV e o Check-list saem sem a lista de itens; se depois a DANFE ou o XML aparecerem, envie na tela de cadastro que os dados são anexados à mesma NF (sem duplicar o documento).</p>
        <p className="mt-3 font-semibold text-slate-900">Com o XML da NF-e</p>
        <p>O arquivo .xml continua aceito. Nesse caso, anexe o PDF da DANFE no mesmo cadastro, pelo botão <B>Anexar PDF da DANFE</B>.</p>
        <p className="mt-3 font-semibold text-slate-900">NF de material ou de serviço e PDF da DANFE</p>
        <Lista>
          <li>Na prévia, o sistema mostra se a NF é de <B>Material</B> ou de <B>Serviço</B>, identificado pelo CFOP dos itens (ex.: <B>5124/6124 — industrialização efetuada para outra empresa</B>, ou 5933/6933 — serviço com ISSQN) e pela natureza da operação. Confira e, se precisar, troque antes de cadastrar. NF com CFOP de serviço e de compra ao mesmo tempo aparece como “NF mista” e fica como Material.</li>
          <li>O certificado entra como última página do PDF da NF. <B>Material</B>: Certificado de Recebimento de Bens (fiel de armazenagem, perito, fiel de suprimentos e gestor). <B>Serviço</B>: Certificado de Prestação de Serviços, com assinatura só da <B>Estocagem</B> (servidor responsável).</li>
          <li><B>Certificado errado</B> (comum em NF digitalizada cadastrada com o tipo errado): o <B>Controle</B> e o <B>administrador geral</B> usam <B>Acertar o certificado da NF</B>, no quadro <B>Documentos da NF</B>. O sistema mostra o certificado atual do PDF; escolha o modelo correto (Recebimento de Bens ou Prestação de Serviços), informe o motivo e clique em <B>Refazer o PDF com este certificado</B>. O PDF da NF é refeito (páginas da nota + certificado novo, com os campos de assinatura) e substitui o anterior; o tipo da NF passa a ser o do modelo. Também serve para acrescentar o certificado quando ele não entrou. Assinaturas que já estavam no PDF anterior não passam para o novo e precisam ser feitas de novo; o sistema avisa antes. Tudo fica no histórico da NF.</li>
          <li>Se o PDF da DANFE tiver texto, o sistema confere se a chave de acesso é a mesma do XML. DANFE escaneada não dá para conferir: confira o número antes de enviar.</li>
          <li>O tipo pode ser trocado depois em <B>Editar OC, tipo da NF e observações</B>, na página da NF. A troca vale para o PDF da NF anexado depois dela.</li>
        </Lista>
        <p className="mt-3 font-semibold text-slate-900">Também aceito: PDF da consulta completa no Portal da NF-e</p>
        <Passos>
          <li>Acesse o Portal da NF-e (nfe.fazenda.gov.br) → <B>Consultar NF-e</B> → informe a chave de acesso.</li>
          <li>Na consulta completa, clique em imprimir e escolha <B>Salvar como PDF</B>.</li>
          <li>Envie esse PDF na tela de cadastro, como faria com o XML.</li>
        </Passos>
        <Dica tipo="atencao">O sistema confere a chave de acesso e a soma dos itens e recusa arquivos inconsistentes.</Dica>
        <Lista>
          <li>O sistema procura a <B>OC</B> nos dados adicionais da nota (escrita como “OC”, “O.C.”, “Ordem de Compra” ou “Pedido”, sempre com 7 dígitos) e preenche sozinha. Quando a nota não informa a OC, o campo fica em destaque e é preciso digitá-la: <B>nenhuma NF é cadastrada sem OC</B>.</li>
          <li>Marque <B>Sob medida</B> quando for o caso e clique em <B>Cadastrar</B>.</li>
          <li>Se a NF já existir sem os dados (por exemplo, importada da planilha antiga), o arquivo é <B>anexado</B> a ela sem alterar a tramitação.</li>
          <li>Sem XML nem PDF? Use <B>Cadastrar manualmente</B> no fim da página.</li>
        </Lista>
      </>,
    },
    {
      id: "pesquisa", titulo: "Pesquisar notas", para: TODOS, conteudo: <>
        <p>Em <Ir href="/notas">{u.papel === "empresa" ? "Minhas notas" : "Notas fiscais"}</Ir>, a pesquisa livre aceita número da NF, chave de acesso, {u.papel === "empresa" ? "" : "empresa, CNPJ, "}OC e empenho. Combine com situação, período de recebimento e faixa de valor.</p>
        <Lista>
          {u.papel !== "empresa" && <li><B>Somente fora do prazo</B> mostra as NF atrasadas em qualquer etapa.</li>}
          {u.papel !== "empresa" && <li>Em <B>Situação</B>, a opção <B>Para armazenar</B> mostra as NF arrecadadas que ainda não foram armazenadas (a mesma lista da aba “Para armazenar” da Estocagem), em qualquer etapa ou já finalizadas. Na lista, elas ganham a etiqueta “Para armazenar”.</li>}
          {u.papel !== "empresa" && <li><B>Tempo total acima de / até (dias)</B> filtra pelo tempo desde a chegada ao depósito (até hoje, ou até a conclusão da NF): por exemplo, acima de 40 com a situação “Em trâmite” mostra as NF paradas há mais de 40 dias. A planilha (CSV) sai com os mesmos filtros.</li>}
          <li><B>Ordenar por</B>: recebimento (mais recentes ou mais antigas primeiro), conclusão (as NF ainda em trâmite ficam no fim), {u.papel !== "empresa" ? "empresa (A a Z), tempo total (maior ou menor primeiro), " : ""}maior valor ou número da NF. A planilha (CSV) sai na mesma ordem.</li>
          <li><B>Exportar planilha (CSV)</B> baixa o resultado para abrir no Excel.</li>
          <li>Clique no número da NF para ver a página completa.</li>
        </Lista>
      </>,
    },
    {
      id: "itens", titulo: "Pesquisar itens das notas", para: ["admin", "interno", "consulta"], conteudo: <>
        <p>Na aba <Ir href="/notas/itens">Itens das notas</Ir>, digite o produto procurado, por exemplo <B>camisa M</B>, <B>gandola camuflado G</B> ou <B>calça 42</B>.</p>
        <Lista>
          <li>A busca considera o nome do produto, a <B>descrição completa</B> informada pela empresa e o código.</li>
          <li>Acentos são ignorados e palavras parecidas também são encontradas (“camisa” acha “camiseta”).</li>
          <li>Tamanhos e números curtos (P, M, G, GG, 42) precisam aparecer como palavra inteira.</li>
          <li>O resultado mostra cada item com quantidade e valores, agrupado pela NF, e o total encontrado.</li>
        </Lista>
        <Dica>Só aparecem itens das NF que têm XML ou PDF da consulta anexado.</Dica>
      </>,
    },
    {
      id: "entrando", titulo: "Itens entrando", para: ["admin", "interno", "consulta"], conteudo: <>
        <p>A aba <Ir href="/notas/entrando">Itens entrando</Ir> mostra, somado por item do estoque, tudo o que está nas NF em tramitação e nas finalizadas ainda não armazenadas.</p>
        <Lista>
          <li>Em cada item: o PI e a descrição do estoque, a <B>quantidade total</B>, as <B>caixas previstas</B> pelo CXP, quantas NF trazem o item e <B>onde está</B> (quantidade por etapa).</li>
          <li>Clique no item para ver as NF, a empresa, a etapa e a quantidade de cada uma.</li>
          <li>Filtre por texto (item, PI, NF ou empresa), etapa e empresa; ordene por quantidade, número de NF ou nome. Marque <B>Só sem correlação</B> para ver o que ainda não foi ligado ao estoque.</li>
        </Lista>
      </>,
    },
    {
      id: "detalhe", titulo: "Página da NF", para: TODOS, conteudo: <>
        <Lista>
          {u.papel !== "empresa" && <li><B>Falta e entrega da falta</B>: a NF recebida a menor fica marcada como <B>NF Parcial</B>, e a página dela lista o que faltou (pelo último Check-list). Quando o fornecedor entregar a falta, quem cadastra NF clica em <B>Registrar entrega da falta</B> na NF original, em vez de cadastrar a NF de novo: começa um novo trâmite no Pré Recebimento, com a etiqueta <B>Complemento de falta</B>, ligado à NF original, só com os itens e as quantidades que faltavam (o TAV e o Check-list conferem essas quantidades) e com o valor da falta, para não contar a NF duas vezes. Se a NF original tem XML, a DANFE em PDF é gerada e anexada sozinha. O sistema não deixa cadastrar a mesma NF (mesmo número e empresa) duas vezes e indica esse caminho. Registros duplicados antigos podem ser ligados à NF original pelo administrador geral, na página da NF.</li>}
          {u.papel !== "empresa" && <li><B>Caminho da tramitação</B>: em que etapa a NF está, quando passou por cada uma e quanto tempo ficou.</li>}
          {u.papel !== "empresa" && <li><B>Posição na fila (PEPS) e previsão</B>, no quadro principal das NF em trâmite: a posição da NF na fila do setor atual e no ranking geral das NF em trâmite (pela ordem de chegada ao depósito), a previsão de saída do setor (NF à frente divididas pela vazão do setor nos últimos 60 dias) e a previsão de finalização do trâmite (somando o tempo típico de cada etapa seguinte nos últimos 180 dias, ou o prazo da etapa quando não há histórico). Em “Como a previsão foi calculada” aparece a conta de cada etapa. É uma estimativa em dias corridos, para orientar a resposta sobre o andamento da NF.</li>}
          <li><B>Dados da NF-e</B> e, no quadro <B>Itens</B> (recolhido), os botões <B>Itens da NF</B> e <B>Itens × estoque (PI)</B>, que mostram uma tabela ou a outra, quando há XML ou PDF anexado. <B>Baixar XML</B> aparece quando o XML foi enviado.</li>
          {u.papel === "empresa"
            ? <li><B>Situação atual</B> e data da <B>última movimentação</B> da NF.</li>
            : <>
              <li><B>Comentários</B>: o que os usuários escreveram (observações, o texto digitado ao tramitar e as observações das decisões do parecer), do mais recente para o mais antigo, com as menções e os “ciente”. É o mesmo conteúdo do botão <B>Comentários</B> da fila, e o último comentário aparece na coluna Observações.</li>
              <li><B>Histórico do sistema (auditoria)</B>: tudo o que aconteceu com a NF, em ordem, com data, hora e usuário. Cada registro é marcado como <B>Sistema</B> (mensagens automáticas: tramitações, documentos, assinaturas, pareceres, alterações) ou <B>Comentário</B>.</li>
            </>}
          {u.papel !== "empresa" && u.papel !== "consulta" && <li><B>Nova observação</B>: registra um comentário no histórico sem movimentar a NF.</li>}
        </Lista>
      </>,
    },
    {
      id: "gerencial", titulo: "Gerencial", para: INTERNOS, conteudo: <>
        <Lista>
          <li><B>Visão geral</B>: NF em cada setor por situação do prazo, as 10 mais antigas de cada setor e os números do período escolhido.</li>
          <li><B>Alertas</B>: o que pede ação agora — NF paradas há mais do dobro do prazo, setores acumulando, NF ultrapassadas na fila, reprovadas sem retirada, arrecadadas sem armazenagem, idas e voltas e NF que devem estourar o prazo total.</li>
          <li><B>Fluxo e gargalos</B>: quanto entrou e saiu de cada setor, a fila hoje, a espera prevista para quem chega (lei de Little) e o gargalo atual; o estoque de NF por setor dia a dia; chegadas × saídas por semana.</li>
          <li><B>Fila (FIFO)</B>: se cada setor está despachando na ordem de chegada, <B>quais NF furaram a fila</B> (NF sob medida não entram; compilado por empresa: clique na empresa para ver as NF, o setor, quando chegou e saiu, quem despachou e quantas NF mais antigas ficaram para trás), quais NF foram ultrapassadas por outras mais novas e o envelhecimento da fila por faixa de dias. Em <B>Tolerância de ordem da fila</B>, o administrador geral define quantos dias de diferença de chegada são aceitos (padrão e por setor, ex.: filas de contagem paralelas): NF que chegaram dentro desse intervalo podem sair em qualquer ordem sem contar como furar a fila.</li>
          <li><B>Previsão</B>: data prevista de finalização de cada NF em trâmite, pelo tempo típico das etapas que faltam, e quantas devem finalizar em 7, 15 e 30 dias.</li>
          <li><B>Retrabalho</B>: devoluções e reprovações por setor, percentual de NF finalizadas de primeira e as NF com idas e voltas.</li>
          <li><B>Tempos de tramitação</B>: evolução mês a mês do tempo total ou de um setor, com a faixa onde está a maioria das NF e a tendência (aumento ou redução).</li>
          <li><B>Produtividade diária</B>: quantas NF cada setor despachou por dia no período, média por dia útil e quem tramitou.</li>
          <li><B>Capacidade (caixas)</B>: quantas <B>caixas</B> passaram junto com as NF, para medir a capacidade real de processamento. Por setor: NF despachadas, caixas, caixas por NF, NF e caixas por dia útil, o <B>melhor dia</B> e a <B>melhor semana</B> em caixas (o máximo que o setor já processou). Mostra também as caixas recebidas × finalizadas por semana (num gráfico, e as NF em outro) e, para o setor escolhido, as caixas e as NF despachadas por dia e por semana. As caixas vêm do padrão do estoque (CXP) ou dos volumes da NF; os totais com “+” são mínimos, porque algumas NF não têm o total de caixas conhecido.</li>
          <li><B>Fornecedores</B>: NF recebidas, valores, reprovação e tempo médio por empresa.</li>
        </Lista>
        <Dica>Passe o mouse sobre os gráficos para ver os valores exatos.</Dica>
      </>,
    },
    {
      id: "relatorio", titulo: "Relatório mensal", para: INTERNOS, conteudo: <>
        <p>Em <Ir href="/relatorios">Relatório mensal</Ir>, escolha o mês para ver NF recebidas, finalizadas e reprovadas (com percentuais), tempo médio de tramitação, tempo por etapa, comparação com os últimos 12 meses, resumo por empresa e as reprovações do mês. Use <B>Imprimir / PDF</B> para gerar o documento.</p>
        <p className="mt-2">Os <B>Indicadores de desempenho da Divisão Técnica</B>, com a classificação pela meta (Ótimo, Bom ou Insatisfatório):</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li><B>Tempo de Perícia de Material</B>: tempo médio na etapa Perícia das NF com a perícia concluída no mês (Ótimo até 3 dias, Bom até 5, Insatisfatório acima de 5), com o percentual de perícias visuais aprovadas e reprovadas (pelo parecer emitido na ferramenta; “Aceitável” conta como aprovada) e o total de perícias.</li>
          <li><B>Tempo de Arrecadação</B>: tempo médio do recebimento (Pré-Recebimento) até a finalização, das NF finalizadas no mês (Ótimo até 30 dias, Bom até 40, Insatisfatório acima de 40).</li>
          <li><B>Indicadores apurados no ano</B>: os dois indicadores de janeiro até o mês escolhido, com a média.</li>
          <li><B>Tempo das NF em Perícia</B> e <B>em Contagem</B>: as NF que estão hoje nessas etapas, com os dias na etapa e o total (Ótimo até 10 dias na etapa, Bom até 15, Insatisfatório acima de 15).</li>
          <li><B>Tempo das NF nos setores</B>: gráfico e tabela do tempo médio em cada etapa e do tempo total, mês a mês, nos últimos 12 meses.</li>
          <li><B>Acompanhamento de NF reprovadas</B>: empresa, NF, itens, quantidade, data e motivo da reprovação e a situação (aguardando retirada, retirada pelo fornecedor ou de volta ao trâmite), com as reprovadas do mês e as anteriores ainda não retiradas.</li>
          <li><B>Acompanhamento de Mapas de devolução</B>: por ano do mapa e por CAM (quantidade, finalizados até o mês anterior e até o mês escolhido, com o percentual) e a situação de hoje.</li>
        </ul>
        <p className="mt-2">O quadro <B>NF que subsidiam PANT</B> (Proposta de Alteração de Norma Técnica) lista as NF <B>reprovadas pela Perícia</B> (visual ou laboratorial) e <B>aprovadas pela Técnica</B> (Aprovado ou Aprovado por Decisão Gerencial) <B>e pelo Diretor</B> (Arrecadar ou Arrecadar Parcialmente), no mês da resolução do Diretor. Para cada NF aparecem o resultado e as observações da Perícia e os comentários da Técnica e do Diretor no parecer, que orientam a PANT, para registro nas reuniões mensais. A <B>Técnica</B> e o <B>administrador geral</B> podem <B>incluir</B> uma NF na lista do mês (pelo número, dizendo o que a PANT deve tratar) e <B>retirar da lista</B> uma NF que não gera PANT (com o motivo); os dois ajustes podem ser desfeitos e ficam no histórico da NF.</p>
      </>,
    },
    {
      id: "admin", titulo: "Administração", para: ["admin"], conteudo: <>
        <p className="font-semibold text-slate-900">Caminho da tramitação</p>
        <Lista>
          <li><B>Contagem por pesagem</B> (temporário, só o administrador geral): levantamento das NF que aguardam a contagem (por etapa), item a item, com os volumes pelo CXP e os volumes a pesar por amostragem (mesma tabela). Marque as NF que ficam com contagem 100% e gere o <B>plano em PDF</B> (resumo, metodologia, plano por NF e item e campo de aprovação do Diretor).</li>
          <li>Renomeie etapas, ajuste prazos, defina o <B>setor</B> de cada etapa (etapas com o mesmo setor são atribuídas juntas aos usuários) e use ▲ ▼ para mudar a ordem. As mudanças valem na hora.</li>
          <li>Marque em cada etapa se ela informa o ID de PA (obrigatório para a NF sair dela) ou se os usuários dela podem alterar o ID de PA a qualquer momento (Controle). Marque também se ela pode reprovar, se os usuários dela emitem o Parecer da Divisão Técnica ou o TAV e Check-list, se exige arrecadação, se marca armazenagem e se é a entrada do material sob medida.</li>
          <li>Uma etapa só pode ser removida quando não houver NF nela.</li>
        </Lista>
        <p className="mt-3 font-semibold text-slate-900">Usuários</p>
        <Lista>
          <li>Crie usuários, defina o perfil e, para internos, os <B>setores</B> em que trabalham (o usuário recebe todas as etapas do setor; o Recebimento inclui Pré Recebimento, Contagem e Reprovadas) e se cadastram NF.</li>
          <li>Para redefinir a senha de alguém, preencha <B>Nova senha</B> e mantenha marcado <B>Exigir troca de senha</B>.</li>
          <li>Desmarque <B>Usuário ativo</B> para bloquear o acesso sem apagar o histórico.</li>
          <li>Use a <B>pesquisa</B> no topo da lista para achar alguém pelo nome, NIP ou CNPJ, e os filtros de perfil, setor e situação.</li>
          <li>Somente o administrador geral pode <B>excluir</B> um usuário (botão no fim da tela de edição). O histórico das NF continua com o nome dele.</li>
        </Lista>
        <p className="mt-3 font-semibold text-slate-900">E-mails automáticos aos fornecedores</p>
        <Lista>
          <li>Os avisos do agendamento ao fornecedor (entrega confirmada, data alterada, ajustes pedidos, recusa, nova mensagem do Depósito, vaga reservada, entrega recebida, não comparecimento e cancelamento pelo Depósito) também vão por <B>e-mail</B>, pela conta Gmail da ferramenta, para o e-mail de contato do agendamento e dos usuários da empresa. O e-mail diz que é <B>automático</B>, traz o link para a ferramenta e nunca mostra quem do Depósito fez a ação. A mensagem do Depósito gera e-mail também quando o agendamento ainda está em <B>rascunho</B> (fornecedor com dúvida antes de enviar). Mensagens seguidas na conversa geram no máximo um e-mail a cada 30 minutos.</li>
          <li><B>Para ligar</B>: na conta Google da ferramenta, ative a <B>verificação em duas etapas</B> e crie uma <B>senha de app</B> (Conta Google → Segurança → Senhas de app). Na Vercel (Settings → Environment Variables), cadastre <B>SMTP_USUARIO</B> (o endereço Gmail), <B>SMTP_SENHA</B> (a senha de app de 16 letras, nunca a senha da conta) e <B>EMAIL_RESPONDER_PARA</B> (o e-mail do Depósito que recebe respostas) e faça um novo deploy.</li>
          <li>Em <Ir href="/admin/agendamento">Admin → Agendamento</Ir> aparece se o envio está ligado, o botão <B>Enviar e-mail de teste</B> e os últimos e-mails (enviado, erro ou <B>sem e-mail cadastrado</B>, quando a empresa não tem e-mail).</li>
          <li><B>E-mails dos fornecedores</B>: o e-mail fica no cadastro do usuário do fornecedor (<Ir href="/admin/usuarios">Usuários</Ir> → Editar → campo <B>E-mail</B>; para mais de um, separe por vírgula). Na lista de usuários, o fornecedor sem e-mail aparece com a etiqueta <B>sem e-mail</B>, e o filtro <B>Situação → Fornecedores sem e-mail</B> mostra só esses. O botão <B>E-mails dos fornecedores</B> (no alto da página Usuários) abre o controle completo: quantos têm e-mail no cadastro, quantos têm só o e-mail informado no agendamento (recebem só os avisos desses agendamentos) e quantos não têm nenhum (não recebem aviso), com o último aviso enviado a cada um, o botão <B>Copiar para o cadastro</B> (usa o e-mail que o próprio fornecedor informou no agendamento) e <B>Baixar planilha (CSV)</B>.</li>
          <li><B>Avisos que não chegaram e reenvio</B>: quando o fornecedor não tinha e-mail (ou o envio deu erro), o aviso fica como <B>não entregue</B>. Ele aparece: no cadastro do fornecedor (quadro vermelho no alto, em Usuários → Editar), na página <B>E-mails dos fornecedores</B> (coluna <B>Não entregues</B> e filtro <B>Com aviso não entregue</B>) e na lista dos últimos e-mails em Admin → Agendamento. Cadastre o e-mail e clique em <B>Reenviar</B>: o fornecedor recebe o mesmo aviso (se havia várias “novas mensagens” do mesmo agendamento, vai só uma). Ao salvar o e-mail de um fornecedor com avisos pendentes, o sistema volta ao cadastro dele com o botão de reenviar. Na página E-mails dos fornecedores, <B>Reenviar N aviso(s)</B> reenvia de uma vez os pendentes de todos que já têm e-mail. O aviso original fica marcado como <B>reenviado</B>, com data e quem reenviou.</li>
        </Lista>
        <p className="mt-3 font-semibold text-slate-900">Modelos de documentos</p>
        <Lista>
          <li>Em <Ir href="/admin/laudo">Modelos de documentos</Ir>, altere os <B>campos fixos</B> (nome, posto e cargo do Diretor e o tratamento na resolução) e salve. Os próximos pareceres saem com os novos valores; os já emitidos mantêm os da época.</li>
          <li>Você pode criar campos fixos novos (ex.: nome do Encarregado da Divisão Técnica) e usá-los no Word com o marcador entre chaves duplas, como {"{{encarregado_nome}}"}.</li>
          <li>Para mudar o texto ou o layout da versão Word do parecer, do TAV ou do Check-list, escolha o documento, baixe o modelo atual, edite no Word ou no LibreOffice, salve como .docx ou .odt e envie. Use <B>Baixar exemplo preenchido</B> para conferir e <B>Restaurar modelo padrão</B> se algo der errado.</li>
        </Lista>
        <p className="mt-3 font-semibold text-slate-900">Estoque (WMS)</p>
        <Lista>
          <li>Em <Ir href="/admin/estoque">Estoque (WMS)</Ir> fica a integração com as planilhas do RPA no GitHub: o catálogo do estoque é atualizado automaticamente todo dia às 6h, ou na hora pelo botão <B>Atualizar agora do GitHub</B>. Também é possível importar o arquivo manualmente.</li>
          <li>Ali se configura a planilha de alocação das UZ, a LOC virtual (REC) e a exigência de todas as UZ alocadas para armazenar.</li>
        </Lista>
        <p className="mt-3 font-semibold text-slate-900">Ajuste do administrador</p>
        <p>Na página da NF, no <B>Caminho da tramitação</B>, o administrador geral clica na etapa para onde a NF deve ir (ou em Finalizada, Retirada pelo fornecedor ou Arquivada, logo abaixo do caminho), escreve a justificativa e confirma em <B>Mover para…</B>. Serve para corrigir erros e acelerar NF; a justificativa é obrigatória e fica no histórico.</p>
        <p className="mt-2"><B>Recebimento confirmado por engano</B>: se a chegada foi confirmada mas o material não foi recebido, clique em <B>Não recebida (volta a Aguardando entrega)</B> (só aparece para NF em trâmite). A NF sai da tramitação e volta para <B>Aguardando entrega</B>, e o agendamento dela volta para <B>Confirmado</B>; os documentos continuam na NF. Depois, quando o material chegar, confirme a chegada de novo no Pré-Recebimento; se não vier, marque <B>Não compareceu</B> ou cancele o agendamento. Só o administrador geral faz esse ajuste, e ele fica no histórico da NF e do agendamento.</p>
        <p className="mt-3 font-semibold text-slate-900">Importar planilha</p>
        <p>Importa usuários e notas da planilha do sistema antigo. Pode ser repetida sem duplicar registros.</p>
      </>,
    },
    ...(u.papel !== "admin" && podeGerirUsuarios(u) ? [{
      id: "usuarios", titulo: "Cadastro de usuários e empresas", para: INTERNOS, conteudo: <>
        <p>Como <B>administrador de usuários</B>, você acessa <Ir href="/admin/usuarios">Usuários e empresas</Ir> no menu lateral.</p>
        <Lista>
          <li><B>Novo usuário</B>: informe nome, login (NIP ou CNPJ), perfil e senha inicial. Para usuários internos, marque os setores em que trabalham (o Recebimento já inclui Pré Recebimento, Contagem e Reprovadas).</li>
          <li><B>Empresa (fornecedor)</B>: crie um usuário com perfil Fornecedor e o CNPJ da empresa como login. Ele verá apenas as NF desse CNPJ.</li>
          <li>Para redefinir a senha de alguém, preencha <B>Nova senha</B> e mantenha marcado <B>Exigir troca de senha</B>.</li>
          <li>Administradores não podem ser criados nem alterados por você; isso cabe ao administrador geral.</li>
        </Lista>
      </>,
    } satisfies Secao] : []),
    {
      id: "fornecedor", titulo: "Para fornecedores", para: ["empresa"], conteudo: <>
        <Lista>
          <li>Em <Ir href="/notas">Minhas notas</Ir> você acompanha as NF emitidas pela sua empresa: os dados da nota, a <B>situação atual</B> e a <B>data da última movimentação</B>.</li>
          <li><B>Enviada para o COMRJ</B> significa que a tramitação no Depósito foi concluída.</li>
          <li><B>Reprovada</B> indica que o material não foi aceito; entre em contato com o Depósito para as providências de retirada e reposição.</li>
        </Lista>
      </>,
    },
    {
      id: "duvidas", titulo: "Dúvidas frequentes", para: TODOS, conteudo: <dl className="space-y-4">
        {(u.papel === "admin" || u.papel === "interno") && <div><dt className="font-semibold text-slate-900">Não vejo nenhuma aba em Minha fila.</dt><dd>Seu usuário ainda não foi associado a nenhuma etapa. Peça ao administrador.</dd></div>}
        {(u.papel === "admin" || u.papel === "interno") && <div><dt className="font-semibold text-slate-900">Tramitei uma NF para o lugar errado.</dt><dd>Quem está na etapa seguinte pode devolvê-la. Em outros casos, o administrador corrige clicando na etapa certa no Caminho da tramitação da NF.</dd></div>}
        {podeCadastrar(u) && <div><dt className="font-semibold text-slate-900">O PDF da SEFAZ foi recusado.</dt><dd>Confira se é a consulta completa do Portal da NF-e (não o DANFE) e se todas as páginas foram salvas.</dd></div>}
        <div><dt className="font-semibold text-slate-900">Uma NF não aparece na pesquisa.</dt><dd>Limpe os filtros e pesquise só pelo número. {u.papel === "empresa" ? "Só aparecem notas emitidas pelo CNPJ da sua empresa." : "Se ainda assim não aparecer, ela pode não ter sido cadastrada."}</dd></div>
        <div><dt className="font-semibold text-slate-900">Os horários estão diferentes.</dt><dd>Todas as datas e horas do sistema seguem o horário de Brasília.</dd></div>
      </dl>,
    },
  ];
  const visiveis = secoes.filter((s) => s.para.includes(u.papel));

  return (
    <div>
      <Cabecalho titulo="Manual do usuário" descricao="Como usar o sistema de tramitação de notas fiscais. O conteúdo abaixo mostra apenas o que se aplica ao seu perfil." />
      <div className="grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav className="lg:sticky lg:top-8 lg:self-start print:hidden">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">Neste manual</p>
          <ol className="space-y-0.5 border-l border-slate-200 text-sm">
            {visiveis.map((s) => (
              <li key={s.id}><a href={`#${s.id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-slate-600 hover:border-marinha hover:text-marinha">{s.titulo}</a></li>
            ))}
          </ol>
        </nav>
        <div className="max-w-3xl space-y-5">
          {visiveis.map((s, i) => (
            <section key={s.id} id={s.id} className="cartao scroll-mt-6 p-6 text-[15px] leading-relaxed text-slate-700">
              <h2 className="mb-3 flex items-baseline gap-3 text-lg font-semibold tracking-tight text-slate-900">
                <span className="text-sm font-medium tabular-nums text-slate-400">{String(i + 1).padStart(2, "0")}</span>{s.titulo}
              </h2>
              {s.conteudo}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
