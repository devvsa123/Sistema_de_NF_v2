-- Resposta pronta "Etiquetas com problemas": inclui o passo a passo de como resolver (campo {como_resolver_etiquetas}).
update respostas_prontas
set texto = replace(texto, 'Por favor, corrija as etiquetas e envie o PDF novamente',
  E'Como resolver:\n\n{como_resolver_etiquetas}\n\nPor favor, corrija as etiquetas e envie o PDF novamente')
where titulo = 'Etiquetas com problemas (lista do verificador)' and texto not like '%como_resolver_etiquetas%';
