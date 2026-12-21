"use client";

import { useFormStatus } from "react-dom";

// Botão de pesquisa com estado pendente: filtrar é a mesma rota mudando os
// parâmetros, então sem isso o clique ficava sem resposta até a lista voltar.
export function BotaoPesquisar() {
  const { pending } = useFormStatus();
  return (
    <button className="botao" disabled={pending} aria-busy={pending}>
      {pending ? "Pesquisando…" : "Pesquisar"}
    </button>
  );
}
