/**
 * "Como resolver" dos problemas do verificador de etiquetas GS1: para cada tipo de mensagem (lib/gs1.ts), um passo a passo
 * em linguagem simples, para o fornecedor corrigir sozinho. Também explica quando vários erros vêm de uma causa só.
 */

export type Ajuda = { chave: string; titulo: string; passos: string[] };

const REGRAS: { chave: string; teste: RegExp; titulo: string; passos: string[] }[] = [
  { chave: "nsn", teste: /NSN \(7001\)/, titulo: "NSN (7001) com tamanho errado", passos: [
    "O NSN é o número de estoque do item na Marinha e fica no campo (7001) do código DataMatrix.",
    "No programa de etiquetas, deixe só os 13 números, sem traços, pontos ou espaços. Errado: 8405-01-234-5678. Certo: 8405012345678.",
    "Confira se são exatamente 13 números. Se faltar um, normalmente é um zero no começo que se perdeu (a planilha tira zeros à esquerda: formate a coluna como texto).",
    "Corrija nas etiquetas do item e da caixa e gere o PDF de novo.",
  ] },
  { chave: "sscc-tam", teste: /SSCC \(00\) deve ter|campo SSCC/, titulo: "SSCC (00) com tamanho errado", passos: [
    "O SSCC identifica cada caixa e tem exatamente 18 números (sem espaços, pontos ou traços).",
    "Ele é formado por: 1 dígito de extensão + o prefixo da sua empresa na GS1 + um número de série da caixa + o dígito verificador.",
    "Gere o SSCC pelo programa de etiquetas ou pelo portal da GS1 Brasil. Não digite à mão.",
  ] },
  { chave: "gtin-tam", teste: /campo GTIN \(01\) deve ter/, titulo: "GTIN (01) com tamanho errado", passos: [
    "Dentro do código, o GTIN (01) sempre tem 14 números.",
    "Etiqueta do item: use o GTIN-13 (código de barras do produto) com um 0 na frente. Ex.: 7891234567895 vira 07891234567895.",
    "Etiqueta da caixa: use o GTIN-14 da caixa (começa com 1 a 9).",
  ] },
  { chave: "data", teste: /\(11\)|AAMMDD|fabricação .* está no futuro/, titulo: "Data de fabricação (11) errada", passos: [
    "A data vai no código no formato AAMMDD: ano, mês e dia, com 2 números cada.",
    "Ex.: 15/03/2026 vira 260315. Não use DDMMAA (150326) nem barras.",
    "Se a data aparece no futuro, normalmente o dia e o mês ou o ano e o dia foram trocados.",
  ] },
  { chave: "estrutura", teste: /identificador de aplicação desconhecido|está vazio ou longo demais|aparece duas vezes/, titulo: "Os campos do código estão “grudados”", passos: [
    "Alguns campos (lote, OC, CODEMP) têm tamanho variável e precisam de um separador (FNC1/GS) depois deles; sem o separador, o leitor junta um campo no outro.",
    "No programa de etiquetas, escolha o tipo “GS1 DataMatrix” e use a opção de montar os campos GS1 (ele coloca os separadores sozinho).",
    "Não digite os parênteses “( )” dentro dos dados do código: eles só aparecem no texto impresso abaixo do código.",
  ] },
  { chave: "tipo-codigo", teste: /QR Code|DataMatrix comum|Code-128 comum/, titulo: "Tipo de código errado", passos: [
    "O manual exige GS1 DataMatrix (o quadradinho) e GS1-128 (o código de barras linear, só na caixa).",
    "No programa de etiquetas, troque o tipo do código para “GS1 DataMatrix” e “GS1-128”. DataMatrix comum, Code-128 comum e QR Code não são aceitos.",
  ] },
  { chave: "nenhum", teste: /Nenhum código GS1 foi encontrado/, titulo: "Nenhum código foi lido no PDF", passos: [
    "Envie o PDF gerado direto pelo programa de etiquetas (Imprimir → Salvar como PDF), não uma foto.",
    "Se precisar digitalizar, use 300 dpi, sem cortes e com os códigos bem nítidos.",
    "Confira se o PDF tem as etiquetas e não outro documento.",
  ] },
  { chave: "sem-item", teste: /não traz etiquetas de item/, titulo: "Falta a etiqueta do item", passos: [
    "Inclua no PDF a etiqueta do item (etiqueta de material, Tabela 7 do manual): basta uma de cada item (PI) da entrega.",
    "O DataMatrix do item traz: GTIN (01), NSN (7001), fabricação (11), lote (10), OC (400) e CODEMP (90).",
  ] },
  { chave: "sem-caixa", teste: /não traz etiquetas de caixa/, titulo: "Falta a etiqueta da caixa", passos: [
    "Inclua no PDF a etiqueta da caixa (etiqueta logística, Tabela 6 do manual).",
    "Ela tem dois códigos: o DataMatrix (com SSCC (00), GTIN-14 da caixa (01), quantidade (37), NSN, fabricação, lote, OC e CODEMP) e o código de barras linear GS1-128 com o SSCC (00).",
  ] },
  { chave: "falta-campo", teste: /falta no DataMatrix/, titulo: "Faltam campos no código", passos: [
    "Acrescente no DataMatrix os campos indicados na mensagem.",
    "Item: GTIN (01), NSN (7001), fabricação (11), lote (10), OC (400) e CODEMP (90). Caixa: os mesmos, mais o SSCC (00) e a quantidade (37).",
  ] },
  { chave: "digito", teste: /dígito verificador errado/, titulo: "Dígito verificador errado", passos: [
    "O último número do GTIN e do SSCC é um dígito de controle calculado a partir dos outros.",
    "Não digite à mão: use o número que está no cadastro do produto na GS1 ou deixe o programa de etiquetas calcular.",
  ] },
  { chave: "gtin-caixa", teste: /a caixa usa o GTIN do item/, titulo: "A caixa está com o GTIN do item", passos: [
    "A caixa tem um GTIN próprio, o GTIN-14, que começa com um número de 1 a 9 (diferente do GTIN do item).",
    "Cadastre o GTIN-14 da caixa no portal da GS1 Brasil (ou use o que já existe) e coloque-o no campo (01) da etiqueta da caixa.",
  ] },
  { chave: "gtin-item", teste: /o item usa um GTIN-14/, titulo: "O item está com o GTIN da caixa", passos: [
    "Na etiqueta do item, use o GTIN-13 do produto (o código de barras da embalagem), com um 0 na frente dentro do código.",
    "O GTIN-14 (que começa com 1 a 9) é só da etiqueta da caixa.",
  ] },
  { chave: "qtd", teste: /quantidade \(37\)/, titulo: "Quantidade (37) da caixa", passos: [
    "No campo (37) coloque quantas unidades do item há dentro da caixa (maior que zero).",
  ] },
  { chave: "oc", teste: /OC da etiqueta .* é diferente da OC/, titulo: "Número da OC diferente", passos: [
    "O campo OC (400) deve ter o número da Ordem de Compra desta entrega (o mesmo da NF e do agendamento).",
    "Atenção ao reaproveitar etiquetas de entregas anteriores: a OC costuma mudar.",
  ] },
  { chave: "codemp", teste: /CODEMP/, titulo: "CODEMP (NCAGE)", passos: [
    "O CODEMP (90) é o código NCAGE da sua empresa, com 5 caracteres, e deve ser o mesmo em todas as etiquetas.",
  ] },
  { chave: "sscc-repetido", teste: /se repete em|já foi usado no agendamento/, titulo: "SSCC repetido", passos: [
    "Cada caixa precisa de um SSCC só dela, que nunca se repete, nem em entregas futuras.",
    "Gere um SSCC novo para cada caixa (o programa de etiquetas ou o portal da GS1 numeram em sequência).",
  ] },
  { chave: "gs1-128", teste: /GS1-128 com este SSCC não foi encontrado|não tem DataMatrix de caixa com o mesmo SSCC/, titulo: "Os dois códigos da caixa não conferem", passos: [
    "A etiqueta da caixa tem dois códigos com o MESMO SSCC: o DataMatrix e o código de barras linear GS1-128.",
    "Confira se os dois estão na etiqueta, inteiros (sem cortes) e com o mesmo número de SSCC.",
  ] },
  { chave: "lote-nf", teste: /não é o lote informado na NF/, titulo: "Lote diferente do informado na NF", passos: [
    "O lote (10) da etiqueta deve ser igual, letra por letra, ao lote informado na NF para o item.",
    "Corrija a etiqueta ou, se o erro estiver na NF, fale com o Depósito pela conversa.",
  ] },
  { chave: "fab-nf", teste: /é diferente da informada na NF/, titulo: "Fabricação diferente da informada na NF", passos: [
    "A data de fabricação (11) da etiqueta deve ser a mesma informada na NF para o item (no formato AAMMDD dentro do código).",
  ] },
  { chave: "gtin-nf", teste: /não consta|não constam/, titulo: "GTIN da etiqueta não está na NF", passos: [
    "O GTIN da etiqueta precisa ser o mesmo do item na NF (campo GTIN/EAN do produto).",
    "Confira se a etiqueta é do item certo e se a NF traz o GTIN do produto.",
  ] },
  { chave: "item-nf", teste: /não corresponde a nenhum item da NF|o GTIN é do item .* mas o NSN/, titulo: "Etiqueta de um material que não é desta NF", passos: [
    "O NSN (7001) da etiqueta mostra qual é o material: os 9 últimos números do NSN são o PI do item (ex.: NSN 8405-19-123-4567 → PI 191234567).",
    "Abra a NF e veja o PI de cada item. Confira se a etiqueta apontada é mesmo de um desses itens.",
    "Se a etiqueta é de outro material (de outra NF ou de outro pedido), retire-a do PDF e coloque a etiqueta certa do item desta NF.",
    "Se o NSN foi digitado errado no programa de etiquetas, corrija o NSN (13 números, sem traços) e gere o PDF de novo.",
  ] },
  { chave: "falta-item-nf", teste: /não tem etiqueta de item: nenhuma etiqueta traz o NSN/, titulo: "Falta a etiqueta de um item da NF", passos: [
    "Cada item (PI) da NF precisa da sua etiqueta de item, com o NSN do item no campo (7001).",
    "Veja na mensagem qual item e qual PI estão sem etiqueta e gere a etiqueta desse item.",
    "Se as etiquetas estão em PDFs separados, escolha todos os arquivos de uma vez ao enviar (segure Ctrl ao clicar): eles são conferidos juntos.",
  ] },
  { chave: "par", teste: /nenhuma etiqueta de caixa|nenhuma etiqueta do item|não tem etiqueta no PDF/, titulo: "Etiqueta faltando para algum item", passos: [
    "Para cada item (PI) da entrega, envie uma etiqueta do item e as etiquetas das caixas desse item.",
  ] },
];

/** Os passos a passo que se aplicam ao resultado (sem repetir) e, se for o caso, o aviso de causa única. */
export function comoResolver(erros: string[], avisos: string[]): { ajudas: Ajuda[]; causaUnica: string | null } {
  const textos = [...erros, ...avisos];
  const ajudas: Ajuda[] = [];
  // "falta no DataMatrix fabricação (11), NSN (7001)…" só aciona a ajuda de campos faltando (não as de cada campo)
  const semFalta = textos.filter((t) => !/falta no DataMatrix/.test(t));
  for (const r of REGRAS) if ((r.chave === "falta-campo" ? textos : semFalta).some((t) => r.teste.test(t))) ajudas.push({ chave: r.chave, titulo: r.titulo, passos: r.passos });
  // código que não pôde ser lido: as etiquetas dele não contam, e aparecem "não traz etiquetas" e avisos de SSCC sem par
  const ilegivel = erros.some((e) => /não pôde ser interpretado|DataMatrix comum|Code-128 comum|QR Code/.test(e));
  const consequencia = textos.some((t) => /não traz etiquetas|não tem DataMatrix de caixa|GS1-128 com este SSCC não foi encontrado/.test(t));
  const causaUnica = ilegivel && consequencia
    ? "Comece pelo primeiro problema: o sistema não conseguiu ler alguns códigos, por isso não contou essas etiquetas. As mensagens “não traz etiquetas” e as de SSCC sem par costumam sumir sozinhas depois dessa correção."
    : null;
  // com a causa única, o passo a passo das consequências só confundiria
  if (causaUnica) return { ajudas: ajudas.filter((x) => !["sem-item", "sem-caixa", "gs1-128"].includes(x.chave)), causaUnica };
  return { ajudas, causaUnica };
}
