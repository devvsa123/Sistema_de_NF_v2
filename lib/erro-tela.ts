/**
 * Mensagem para o usuário quando a chamada ao servidor falha fora do esperado. O caso mais comum: o sistema foi
 * atualizado (nova versão publicada) enquanto a página estava aberta — o botão antigo não encontra mais o servidor.
 */
export const PAGINA_DESATUALIZADA = "O sistema foi atualizado enquanto esta página estava aberta. Recarregue a página e tente de novo.";

export function mensagemDeErro(e: unknown, padrao = "A conexão caiu durante o envio. Tente de novo.") {
  const m = e instanceof Error ? e.message : String(e ?? "");
  if (/unexpected response|Server Action|failed to find|404|deployment/i.test(m)) return PAGINA_DESATUALIZADA;
  if (/fetch|network|Failed to fetch|Load failed/i.test(m)) return padrao;
  return m || padrao;
}
