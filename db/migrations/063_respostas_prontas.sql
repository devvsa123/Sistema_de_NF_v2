-- Respostas prontas do atendimento aos fornecedores: textos-modelo que aparecem como sugestão na conversa do agendamento
-- (pelas palavras da última mensagem do fornecedor). Os campos entre chaves são trocados pelos dados do agendamento.
create table if not exists respostas_prontas (
  id            serial primary key,
  titulo        text not null,
  texto         text not null,
  palavras      text not null default '',   -- palavras-chave separadas por vírgula (para sugerir)
  ordem         integer not null default 0,
  ativo         boolean not null default true,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);

insert into respostas_prontas (titulo, palavras, ordem, texto)
select v.titulo, v.palavras, v.ordem, v.texto from (values
('Não consigo anexar as etiquetas', 'anexar, anexo, enviar, envio, subir, carregar, upload, não consigo, nao consigo, não aceita, não vai, etiqueta, etiquetas, gtin', 10,
'Prezado fornecedor,

Ao enviar o PDF das etiquetas, a ferramenta lê automaticamente os códigos GS1 e só aceita o arquivo se as etiquetas estiverem de acordo com o manual MAR 71000/522N. Quando há problema, aparece logo abaixo do botão um quadro vermelho “Etiquetas fora do padrão”, com a lista do que precisa ser corrigido.

Confira, por favor:
1. O arquivo deve ser um único PDF (até 25 MB), de preferência gerado direto pelo programa de etiquetas. Foto ou digitalização em baixa resolução impede a leitura dos códigos.
2. Devem constar as etiquetas dos ITENS (GS1 DataMatrix com GTIN, NSN, data de fabricação, lote, OC e CODEMP) e as etiquetas das CAIXAS (GS1 DataMatrix com os mesmos dados, mais quantidade e SSCC, e o código de barras GS1-128 com o SSCC).
3. Não são aceitos QR Code nem DataMatrix/Code-128 comuns (sem o padrão GS1).
4. A OC gravada nas etiquetas deve ser a mesma deste agendamento ({oc}).

Se o quadro vermelho aparecer, copie e cole aqui o texto dele que orientamos exatamente o que corrigir.'),
('Etiquetas com problemas (lista do verificador)', 'erro, erros, problema, problemas, fora do padrão, verificação, verificador, corrigir, correção, etiqueta, etiquetas', 20,
'Prezado fornecedor,

Na conferência automática das etiquetas GS1 deste agendamento, encontramos o seguinte:

{problemas_etiquetas}

Por favor, corrija as etiquetas e envie o PDF novamente neste mesmo agendamento (passo 2). Não é preciso criar outro agendamento.'),
('Aceite excepcional das etiquetas', 'excepcional, aceitar, aceite, aceitam, receber assim, mesmo assim', 30,
'Prezado fornecedor,

Na conferência automática das etiquetas GS1 deste agendamento, encontramos o seguinte:

{problemas_etiquetas}

Desta vez, vamos aceitar as etiquetas em caráter excepcional, para não atrasar a sua entrega. Pedimos encarecidamente que as próximas remessas já venham corrigidas: as etiquetas no padrão permitem a leitura direta no nosso sistema de armazenagem (WMS), o que torna o recebimento mais rápido e faz a sua Nota Fiscal andar mais depressa no processo de pagamento.'),
('SSCC e GTIN-14 da caixa', 'sscc, gtin-14, gtin 14, gtin14, gtin-13, gtin 13, caixa, gs1-128, gs1 128, código de barras, codigo de barras, linear, uf, indicador', 40,
'Prezado fornecedor,

A diferença entre o GTIN-14 da caixa e o GTIN-13 do item é esperada e não interfere na leitura do SSCC. Pelo manual MAR 71000/522N:
• Etiqueta do item: GTIN-13 do produto.
• Etiqueta da caixa: GTIN-14 = o GTIN-13 do item com um dígito indicador de 1 a 9 na frente e o dígito verificador recalculado (não pode ser o GTIN do item com “0” na frente).
• SSCC (campo 00, 18 dígitos): identifica cada caixa. Deve estar no código de barras linear GS1-128 e no DataMatrix da mesma caixa, com o mesmo número. Cada caixa física tem um SSCC próprio, que não pode se repetir nem ser reaproveitado de outra entrega.

Quando o SSCC dá erro, a causa costuma ser o GS1-128 ilegível (PDF em baixa resolução, barras cortadas ou sem margem branca), SSCC diferente entre o GS1-128 e o DataMatrix, dígito verificador errado ou SSCC repetido. Se puder, cole aqui o texto do erro que aparece em vermelho.'),
('Data de fabricação e lote nas etiquetas', 'data, fabricação, fabricacao, lote, aammdd, ddmmaa, dia, mês, mes, validade', 50,
'Prezado fornecedor,

No código GS1, a data de fabricação (campo 11) deve ser gravada no formato AAMMDD: ano, mês e dia, nessa ordem. Exemplo: 12/05/2026 é gravada como 260512. A data e o lote devem ser idênticos na etiqueta do item e na da caixa, e iguais aos informados na NF (grupo de rastreabilidade do XML, quando houver).'),
('Prazo mínimo para agendar', 'prazo, antecedência, antecedencia, data, dia, segunda, terça, amanhã, amanha, vaga, horário, horario, agendar, não aparece, nao aparece, disponível, disponivel', 60,
'Prezado fornecedor,

As entregas precisam ser agendadas com pelo menos {antecedencia} dia(s) útil(eis) de antecedência (sem contar sábados, domingos e feriados). Esse prazo é para o Depósito conferir a NF, o laudo e as etiquetas e, se houver algo a corrigir, você ter tempo de ajustar antes da entrega. Hoje, o primeiro dia disponível é {primeiro_dia}. Na tela do agendamento aparecem só os dias e horários com vaga.'),
('Mudar a data da entrega', 'mudar, remarcar, reagendar, alterar, trocar, atrasar, atraso, adiar, antecipar, outra data', 70,
'Prezado fornecedor,

Para mudar a data, abra este agendamento ({codigo}), escolha um novo dia e horário com vaga no passo 3 e envie de novo. A nova data volta para a conferência do Depósito e você é avisado quando for confirmada. Se não houver vaga que atenda, responda por aqui que verificamos um encaixe.'),
('Laudo laboratorial', 'laudo, laboratório, laboratorio, ensaio, análise, analise, vencido, validade, meses', 80,
'Prezado fornecedor,

O laudo laboratorial deve ser anexado em PDF no passo 2 e ter sido emitido há no máximo {laudo_meses} meses. Laudos fora desse prazo não são aceitos: será necessário providenciar um laudo novo. Se o Termo de Referência do seu contrato não exige laudo, marque a opção correspondente abaixo do campo do laudo.'),
('NF, XML e OC', 'xml, nota, nf, danfe, chave, oc, ordem de compra, empenho, valor, nf-e, nfe', 90,
'Prezado fornecedor,

Para agendar, envie de preferência o XML da NF-e (a ferramenta lê os dados e os itens automaticamente) ou o PDF da DANFE. A NF deve trazer o número da Ordem de Compra (OC); se não trouxer, a ferramenta pede para informar. Cada agendamento corresponde a uma NF, e você pode marcar várias NF no mesmo dia e horário.'),
('Recebemos, vamos verificar', '', 100,
'Prezado fornecedor,

Recebemos a sua mensagem. Vamos verificar e retornamos por esta conversa assim que possível.')
) as v(titulo, palavras, ordem, texto)
where not exists (select 1 from respostas_prontas);
