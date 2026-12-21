/**
 * Mensagem para o usuário quando a chamada ao servidor falha fora do esperado. O caso mais comum: o sistema foi
 * atualizado (nova versão publicada) enquanto a página estava aberta — o botão antigo não encontra mais o servidor.
 */
export const PAGINA_DESATUALIZADA = "O servidor não respondeu como esperado (a página pode ter ficado desatualizada depois de uma atualização do sistema). Recarregue a página e tente de novo; se continuar, avise o Depósito.";

export const ERRO_GENERICO = "Algo deu errado no servidor. Tente de novo; se continuar, avise o Depósito.";

// Erro técnico cru (banco, rede interna, programação) não vai para a tela: pode expor nome de tabela/coluna e não
// ajuda quem opera. Mensagem de negócio, escrita para o usuário, continua passando como está.
const ERRO_TECNICO = /postgres|relation "|column |duplicate key|violates|syntax error|invalid input|value too long|numeric field|password authentication|permission denied for|connection terminated|ECONN|ETIMEDOUT|ENOTFOUND|EPIPE|TypeError|ReferenceError|Cannot read|is not a function|undefined is not|neon|sqlstate|\bat \S+ \(/i;

export function mensagemDeErro(e: unknown, padrao = "A conexão caiu durante o envio. Tente de novo.") {
  const m = e instanceof Error ? e.message : String(e ?? "");
  if (/unexpected response|Server Action|failed to find|404|deployment/i.test(m)) return PAGINA_DESATUALIZADA;
  if (/fetch|network|Failed to fetch|Load failed/i.test(m)) return padrao;
  if (!m || ERRO_TECNICO.test(m)) {
    console.error(e);
    return ERRO_GENERICO;
  }
  return m;
}
