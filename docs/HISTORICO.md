# Histórico de criação do Sistema de Tramitação de NF — DepFMRJ

Este documento conta como o sistema foi construído, em que ordem, com quais decisões e com quais problemas no caminho.
Serve para que outra pessoa (ou outra organização) consiga **replicar** o sistema: publicar esta mesma base de código ou
reconstruí-la do zero seguindo as mesmas fases.

- **Período:** 11/11/2026 a 07/12/2026, com 119 commits e 57 migrações do banco.
- **Repositório:** `devvsa123/Sistema_de_NF_v2`.
- **Sistema anterior:** `devvsa123/controledepfard-v2`, feito em Streamlit com Google Planilhas.
- **Como foi feito:** o administrador geral do Depósito pediu as funções, em português e com exemplos reais (prints,
  números de NF, planilhas). O Claude Code, um agente de programação, implementou cada pedido, testou localmente no
  navegador, atualizou o manual e publicou. O método está descrito na seção 7.

---

## 1. O problema

O Depósito recebe material de fornecedores com nota fiscal (NF). Cada NF percorre um caminho de setores até ser
finalizada:

> Pré-Recebimento → Perícia → Encarregadoria Técnica → Diretor → Contagem → Estocagem → Controle → Abastecimento (Gestor patrimonial) → Controle

Em cada setor há documentos para emitir, assinaturas digitais, prazos e conferências. O sistema antigo era uma planilha
Google com uma tela Streamlit e tinha estes problemas:

- não controlava quem podia mover cada NF;
- não guardava documentos nem conferia assinaturas;
- não falava com o estoque (WMS);
- ficava lento com o volume de dados.

O objetivo foi um sistema web **gratuito** (planos free), com:

- fila de trabalho por setor;
- documentos gerados pelo próprio sistema;
- assinatura digital conferida;
- integração com o estoque;
- agendamento de entregas pelos fornecedores;
- painéis gerenciais.

---

## 2. Arquitetura e tecnologias

| Camada | Escolha | Por quê |
| --- | --- | --- |
| Aplicação | **Next.js 16** (App Router, *server actions*), React 19, TypeScript | Uma base só para telas e servidor; hospedagem gratuita na Vercel |
| Estilo | Tailwind CSS v4 | Telas consistentes sem biblioteca de componentes |
| Banco | **Postgres** no **Neon** (plano gratuito, região São Paulo), biblioteca `postgres` | SQL direto, sem ORM; migrações numeradas em SQL puro |
| Arquivos | **Cloudflare R2** (S3 compatível, via `aws4fetch`) | 10 GB grátis; sem R2 os arquivos vão para o banco (só para testes) |
| Hospedagem | **Vercel** (região `gru1`, São Paulo) + *cron jobs* | Deploy automático a cada push na `main` |
| PDF | `pdf-lib` (gerar, carimbar, preparar campos de assinatura), `unpdf`/`pdfjs-dist` (ler texto) | Documentos e leitura de DANFE no servidor |
| XML da NF-e | `fast-xml-parser` | Leitura do XML oficial |
| Assinatura digital | `pkijs` + `asn1js` | Conferência de PAdES/CMS (gov.br e ICP-Brasil) |
| Planilhas | `read-excel-file` | Importação do sistema antigo e da planilha do WMS |
| ZIP | `fflate` | Pacote final da NF |
| Senhas | `bcryptjs` | Hash das senhas |

Importante: o Next.js 16 é diferente das versões anteriores. O arquivo `AGENTS.md` lembra que, antes de escrever código,
é preciso consultar a documentação que vem em `node_modules/next/dist/docs/`.

### Estrutura de pastas

| Pasta | Conteúdo |
| --- | --- |
| `db/migrations/` | Estrutura do banco, de `001_inicial.sql` a `057_…sql`. São aplicadas por `scripts/migrate.mjs` **em todo build** (`npm run build`). |
| `lib/` | Regras de negócio, uma por arquivo: `fluxo.ts` (tramitação), `notas.ts`, `nfe.ts`/`nfe-pdf.ts`/`nfe-danfe.ts` (leitura de NF), `documentos.ts`, `assinatura.ts`/`assinador.ts`, `estoque.ts`/`correlacao.ts`, `agendamento.ts`, `gerencial.ts`, `pacote.ts`, `complemento.ts`, `caixas.ts` etc. |
| `app/(publico)/` | Login, configuração inicial, troca de senha, cadastro de fornecedor |
| `app/(app)/` | Telas internas: fila (página inicial), notas, agendamentos, gerencial, relatórios, mensagens, mapas de devolução, manual, administração |
| `app/acoes/` | *Server actions* (formulários) |
| `app/api/` | Downloads (documentos, CSV, XML, histórico, pacote) e *cron jobs* |
| `components/` | Componentes de tela (fila, gráficos, formulários) |
| `modelos/` | Modelos Word/ODT padrão (TAV, check-list, laudo) |
| `assistente/` | Programa em Go do antigo Assistente de Assinatura. Foi **retirado do ar** (ver seção 4.4) e fica só como referência. |

### Perfis de acesso

- `admin`: administrador geral; faz tudo. Existe também o "administrador de usuários", que só cadastra usuários.
- `interno`: usuário de um **setor**, que recebe todas as etapas daquele setor.
- `consulta`: só consulta.
- `empresa`: o fornecedor. Vê **somente** as NF do próprio CNPJ, só a situação atual e a data da última movimentação.

---

## 3. Como replicar (publicar esta base)

### 3.1 Contas necessárias (todas com plano gratuito)

1. **GitHub**, com uma cópia (*fork*) deste repositório.
2. **Vercel**, ligada ao GitHub.
3. **Neon**, criado pela própria Vercel, como descrito abaixo.
4. **Cloudflare**, para o R2. É opcional, mas recomendado em produção.

### 3.2 Passo a passo

1. Na Vercel, crie um projeto **importando o repositório**.
2. Em **Storage → Create Database → Neon (Postgres)**, escolha o plano gratuito e a região **São Paulo (sa-east-1)**,
   e conecte o banco ao projeto. A variável `DATABASE_URL` é criada sozinha.
3. Em **Settings → Functions**, escolha a região **São Paulo (gru1)**.
4. Em **Settings → Environment Variables**, cadastre as variáveis da tabela abaixo. **Nunca** coloque os valores no
   código nem os envie por chat.
5. Faça o **Deploy**. O build roda as migrações e cria todas as tabelas.
6. Abra o site. Na primeira vez aparece a tela **Configuração inicial**: crie o administrador geral **logo em seguida**.
7. Em **Administração**, configure nesta ordem:
   1. **Caminho** da tramitação: etapas, prazos e setores.
   2. **Usuários** por setor.
   3. **Documentos da NF**: quais são exigidos em cada etapa e se o pacote final é obrigatório.
   4. **Modelo do laudo**.
   5. **Estoque (WMS)**.
   6. **Agendamento**: janelas e capacidade.
   7. **Amostragem**.
8. Se vier do sistema antigo, use **Importar** e envie o `.xlsx` da planilha antiga, importando primeiro os usuários e
   depois as notas.

| Variável | Obrigatória | Para quê |
| --- | --- | --- |
| `DATABASE_URL` | sim | Conexão com o Postgres. `POSTGRES_URL` também é aceita. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | recomendada | Arquivos no Cloudflare R2. O token deve ter permissão *Object Read & Write* **só no bucket**. |
| `PLANILHAS_GITHUB_TOKEN` | para o WMS | Token do GitHub **somente leitura** (Contents: Read-only) no repositório das planilhas do RPA |
| `CRON_SECRET` | para os crons | Texto secreto que protege `/api/cron/*` |

Os *cron jobs* ficam em `vercel.json`:

- `/api/cron/estoque`, diariamente às 09h UTC (06h de Brasília): busca a planilha do estoque no GitHub.
- `/api/cron/limpeza`, diariamente às 06h30 UTC: apaga arquivos antigos de agendamento para não estourar o plano gratuito.

### 3.3 Desenvolvimento local

```bash
npm install
```

```bash
echo 'DATABASE_URL=postgres://postgres@localhost:5432/nf' > .env.local
```

```bash
npm run migrate
```

```bash
npm run dev
```

Antes de cada commit, rode:

```bash
npx tsc --noEmit -p .
```

```bash
npx eslint
```

```bash
npx next build
```

Os testes de tela foram feitos com **Playwright** apontando para `next start`. O banco de teste era separado e tinha
uma sessão de usuário criada direto na tabela de sessões, para entrar como administrador ou como fornecedor sem
digitar senha.

---

## 4. Linha do tempo (o que foi feito e em que ordem)

As datas são as dos commits. Cada fase corresponde a um ou mais pedidos do administrador.

### 4.1 Fundação: 11/11

- **Nova base em Next.js + Postgres** com:
  - login por NIP/CNPJ e troca obrigatória de senha no primeiro acesso;
  - perfis de acesso;
  - etapas configuráveis;
  - fila por etapa com semáforo de prazo;
  - tramitação em lote: a NF anda uma casa para frente ou para trás no caminho definido pelo administrador.
- **Importação da planilha antiga**, incluindo as linhas repetidas da mesma NF, como uma nova entrega após reprovação
  (migração 002).
- **Cadastro de NF**:
  - pelo XML da NF-e;
  - pelo **PDF da consulta no Portal da NF-e**;
  - pela **chave de acesso**. Esta opção foi feita e depois desfeita a pedido do usuário; a tela voltou a XML, PDF ou
    cadastro manual.
- **Área Gerencial**: NF por setor e prazo, as mais antigas, evolução mensal, despachos por dia, visão por fornecedor.
- **Busca por itens**, aproximada, sem acentos (`camisa` ≈ `camiseta`); migrações 004 e 005.
- **Manual do usuário** dentro do sistema, adaptado a cada perfil.

### 4.2 Perícia, setores e documentos do recebimento: 12/11 e 13/11

- **Laudo pericial**: modelo em Word editável no sistema, emitido só pela Perícia (006 e 007).
- **OC** (ordem de compra) identificada automaticamente e de preenchimento obrigatório.
- **Administrador dividido** em geral e de usuários (008). **Usuários cadastrados por setor** (009). Exclusão de usuário
  sem perder os registros feitos por ele (011).
- **TAV** (Termo de Abertura de Volumes) e **Check-list** gerados pelo sistema (010 a 017):
  - número automático sequencial por ano (`0001/2026`);
  - novo layout;
  - relação de itens para contagem.
- **Integração com o WMS**:
  - catálogo do estoque lido da planilha `controle-estoque.xlsx`, publicada por um RPA num repositório GitHub privado;
  - correlação **item da NF × PI do estoque**;
  - **plano de caixas pelo CXP** (caixa-padrão);
  - quebra pela **grade de tamanhos**;
  - **alocação das UZ** por ID de PA para liberar a armazenagem (012 e 018).
- Fila em **ordem de chegada** ao depósito (PEPS/FIFO), **ID de PA** obrigatório para tramitar (019), **menções** de
  pessoas e setores nas observações (020), itens rápidos na fila.

### 4.3 Documentos e assinatura digital: 14/11 a 19/11

- **Documentos da NF** (021): NF/DANFE, OC, laudos do fornecedor, TAV, check-lists, relatório de ensaio. Cada PDF
  enviado tem a **assinatura digital conferida**:
  - integridade;
  - titular;
  - data;
  - tipo do certificado (gov.br ou ICP-Brasil).
- TAV e Check-list em **PDF com campos de assinatura**.
- **Etapa Diretor** (022) e assinatura dentro do sistema. Veja a seção 4.4.
- **Parecer da Divisão Técnica** em PDF, numerado, com as decisões registradas na assinatura (027 e 028).
- **Check-list da Contagem** (029): itens com PI confirmado, peso líquido e discrepância por item.
- **Vice-Diretor** assina no impedimento do Diretor (030).
- **NF de material ou de serviço**, identificada pelo CFOP (031).
- **Tolerância da fila FIFO** em dias, por setor, e relatório das NF que "furaram a fila" (032).

### 4.4 A saga da assinatura com token: 17/11

Um caso que vale conhecer antes de replicar:

1. **Primeira tentativa:** um **Assistente de Assinatura** próprio, escrito em Go (pasta `assistente/`).
   - Funcionamento: registrava o endereço `assinanf://`, baixava o PDF, abria no Adobe e devolvia o arquivo assinado.
   - Versões 1.1 e 1.2: adaptações para o proxy corporativo (WinINet) e diagnóstico do certificado da rede.
2. **O antivírus corporativo bloqueou o executável.** A decisão foi **retirar o assistente do ar**, em vez de pedir
   exceção no antivírus.
3. **Solução definitiva:** o **Assinador SERPRO**, um programa oficial já instalado nas máquinas.
   - O navegador fala com o Assinador, que roda localmente em `127.0.0.1`. O endereço `127.0.0.1` é tentado primeiro.
   - O Firefox precisa de uma instrução específica, descrita no manual.
   - O sistema **prepara o PDF com o campo de assinatura** e **confere** o resultado (024).
   - O selo visível mostra o nome completo e o CPF do certificado (025).
4. Também foi corrigido o envio para o R2: ele exige `Content-Length` explícito (erro 411).

### 4.5 Fechamento do trâmite: 23/11 a 26/11

- **Cadastro pelo PDF da DANFE** e **cadastro manual** com a NF digitalizada.
- **Pacote final da NF** (033 e 034): um ZIP com documentos assinados e histórico, baixado antes de finalizar. A
  exigência liga e desliga em Administração.
- PDFs assinados com **validação de longo prazo** (listas de revogação embutidas) passaram a ser aceitos. Foi preciso
  aumentar o limite de nós ASN.1 na leitura.
- **Correlação aprendida pela descrição completa do item**, e não pelo código do fornecedor (035).
- **Campos de assinatura** de cada PDF lidos no envio, alimentando o **check-list geral** da NF (036).
- **Arquivos grandes**: a Vercel limita cada requisição a cerca de 4,5 MB, então o envio passou a ser **em partes** e o
  download em fluxo (038).
- **NF Parcial** (039): recebida a menor no TAV ou no Check-list.
- **Comentários** dos usuários separados das mensagens do sistema (042).
- **Amostragem da perícia** pela NBR 5426 (`lib/amostragem.ts`).
- **NF sob medida**: documentos dispensados e certificado assinado em ordem, de setor em setor.
- **Mapas de devolução** com trâmite próprio (044).
- Finalização em lote das NF do trâmite antigo.

### 4.6 Gestão e previsões: 29/11 e 30/11

- **Prioridades do administrador** (045): várias pendências de uma vez, NF travada, ajuste do caminho dentro da página
  da NF.
- **Busca de NF** com filtros de tempo total e ordenações.
- **Posição na fila e previsão** de saída do setor e de finalização (`lib/previsao.ts`):
  - setor atual: vazão dos últimos 60 dias;
  - etapas seguintes: mediana dos últimos 180 dias.
- **Agendamento de entrega pelos fornecedores** (046 a 048):
  - substitui o Google Forms;
  - cadastro do fornecedor pelo próprio CNPJ, com aprovação;
  - conversa fornecedor × Depósito dentro do agendamento;
  - **sino de notificações**.
- **Limpeza automática do armazenamento** e painel de ocupação dos planos gratuitos (049).
- **Leitura da DANFE em vários leiautes de emissores**. Há duas estratégias de leitura dos itens: por colunas e por
  `qtd × valor unitário = total`.

### 4.7 Agendamento maduro e entrega da falta: 01/12 a 03/12

- **Agendamento pelo XML da NF-e**, que é o caminho recomendado. A DANFE em PDF é gerada a partir do XML (050).
- NF agendada entra no trâmite como **"Aguardando entrega"** (051). O atendimento é feito por chat, e o fornecedor vê
  só "Depósito" como interlocutor.
- **Entrega da falta** (052): a NF recebida a menor ganha um **complemento** vinculado com os itens que faltaram.
  - Os itens vêm do Check-list ou, se ele não existir, todos os itens da NF.
  - Se alguém enviar de novo o XML ou a DANFE de uma NF já cadastrada, o arquivo vai para o complemento em vez de ser
    bloqueado.
- **Ciência** do Depósito em mensagem que não precisa de resposta, e **exclusão do histórico** do agendamento pelo
  administrador geral (053).
- **Grade de recebimento** (054):
  - capacidade contada por **fornecedores distintos**: 3 por dia, sendo 2 de manhã e 1 à tarde;
  - cada fornecedor entrega quantas NF quiser;
  - o fornecedor **não vê** o número de vagas;
  - **declarações obrigatórias**: conformidade com OC e TR, caixa-padrão do COMRJ, etiquetas GS1;
  - opção **"entrega sem laudo laboratorial"**, com uma declaração própria.
- **Total de caixas por NF na fila**, calculado pelo CXP do estoque ou, na falta dele, pelos volumes da NF. Fica
  guardado em `nota_caixas` (055).
- **Gerencial: aba Capacidade**, com caixas × NF despachadas por setor e recebidas × finalizadas por semana. Os gráficos
  são separados; nunca há dois eixos no mesmo gráfico.

### 4.8 Ajustes de operação: 07/12

- **Dispensa de pendências do pacote final** pelo administrador geral (056).
  - Motivo: o Gestor patrimonial assinou pelo gov.br fora do sistema, e o sistema não o reconheceu como Gestor.
  - Regras: exige um motivo, que fica no histórico. A dispensa aparece no check-list e na fila e pode ser desfeita.
- **Cadastro manual de PI com caixa-padrão (CXP)** (057).
  - Motivo: itens com saldo zerado não vêm na planilha do WMS.
  - Regra: o cadastro manual sobrevive às novas importações da planilha, mas se ela passar a trazer o PI com CXP, vale a
    da planilha.
- **Dispensa de documentos e assinaturas durante o trâmite** pelo administrador geral (mesma tabela da 056), com motivo.
- **Acerto do modelo de certificado** (Recebimento de Bens × Prestação de Serviços) pelo Controle, para NF digitalizadas.
- **NF que subsidiam PANT** no Relatório mensal (058): reprovadas pela Perícia e aprovadas pela Técnica e pelo Diretor.
- **Indicadores de desempenho da Divisão Técnica** no Relatório mensal, os mesmos da apresentação mensal, calculados só
  com o que a ferramenta registra (sem migração):
  - Tempo de Perícia de Material e Tempo de Arrecadação, com metas e a série do ano;
  - NF em Perícia e em Contagem hoje; tempo das NF nos setores mês a mês;
  - acompanhamento das NF reprovadas e dos Mapas de devolução (por ano, por CAM e situação).
- **Calendário de entregas interativo** (059): tocando no dia, o Depósito bloqueia/desbloqueia o dia e **reserva a vaga
  para um fornecedor** (entrega combinada por e-mail). A reserva ocupa a vaga até o fornecedor agendar no dia, aparece
  para ele no sino e já vem marcada na escolha do horário; pode deixar o **dia exclusivo** do fornecedor.
- **Bloqueio de um horário numa data** (060): no mesmo painel do dia, o Depósito bloqueia só a manhã ou só a tarde
  (ex.: sexta sem a tarde). O fornecedor deixa de ver o horário; as entregas já marcadas nele continuam.
- **Verificador das etiquetas GS1** (061): no envio do PDF de etiquetas, o navegador lê os códigos GS1 DataMatrix e GS1-128
  (ZXing em WebAssembly, servido em `/zxing`) e o servidor confere as regras da MAR 71000/522N (Tabelas 6 e 7), a OC, o GTIN e o
  lote do XML e o SSCC já usado em outras entregas (`lib/gs1.ts`). Fora do padrão, o PDF não é aceito; o Depósito vê o resultado
  e pode verificar de novo. O XML passa a guardar o GTIN (cEAN) e o lote/fabricação (rastro) de cada item.
- **E-mails automáticos aos fornecedores** (062): cópia por e-mail dos avisos do agendamento, pela conta Gmail da ferramenta
  (SMTP com senha de app; `SMTP_USUARIO`, `SMTP_SENHA`, `EMAIL_RESPONDER_PARA`). Modelo fixo de "e-mail automático, não responda",
  sem o nome de quem agiu no Depósito; envio depois da resposta (`after`), registrado em `emails_enviados`; teste e registro em Admin → Agendamento.

---

## 5. Banco de dados: as migrações

A regra de ouro é **nunca alterar uma migração já aplicada**. Toda mudança é um novo arquivo numerado. O
`scripts/migrate.mjs` registra na tabela `_migracoes` quais já rodaram e aplica só as novas, cada uma numa transação,
a cada build.

| Nº | Assunto |
| --- | --- |
| 001 | Estrutura inicial: usuários, sessões, etapas, notas, eventos, config |
| 002–005 | Importação com linhas repetidas, origem dos dados (XML/PDF), busca aproximada nos itens |
| 006–007 | Laudo pericial e etapa que emite laudo |
| 008–011 | Administrador geral × de usuários, setores, exclusão de usuário |
| 010, 013–017 | TAV e Check-list de Recebimento (modelos, número automático, layout, assinaturas) |
| 012, 018 | Integração com o WMS (catálogo, correlações, UZ) |
| 019–020 | ID de PA na tramitação; menções |
| 021–026 | Documentos da NF, etapa Diretor, assinatura (Adobe → token SERPRO), certificado do usuário, Abastecimento |
| 027–028 | Parecer da Divisão Técnica numerado |
| 029–032 | Check-list da Contagem, Vice-Diretor, tipo de NF (CFOP), tolerância da fila |
| 033–037 | Pacote final, correlação por descrição, campos de assinatura, TAV com um signatário |
| 038–043 | Envio em partes, NF Parcial, ajustes do TAV, comentários |
| 044–045 | Mapas de devolução; sob medida e prioridades |
| 046–051 | Agendamento, mensagens, notificações, limpeza, XML, "Aguardando entrega" |
| 052–054 | Entrega da falta, ciência, grade por fornecedor e declarações |
| 055–057 | Caixas por NF, dispensas do pacote, itens do estoque cadastrados à mão |
| 058 | Ajustes manuais da lista de NF que subsidiam PANT |
| 059 | Reserva de vaga de entrega para um fornecedor |
| 060 | Bloqueio de um horário de entrega numa data |
| 061 | Verificação automática das etiquetas GS1 do agendamento |
| 062 | Registro dos e-mails automáticos aos fornecedores |

A primeira linha de cada arquivo `.sql` explica o motivo da mudança.

---

## 6. Lições aprendidas (leia antes de replicar)

1. **Limites dos planos gratuitos definem a arquitetura.**
   - Vercel: requisição de no máximo ~4,5 MB. Por isso existe o envio em partes.
   - Neon: pouco espaço. Por isso os arquivos vão para o R2, há limpeza automática e um painel de ocupação.
2. **Programa instalado na máquina do usuário esbarra no antivírus.** Prefira ferramentas oficiais já homologadas (o
   Assinador SERPRO) a executáveis próprios. Não peça para desligar o antivírus sem a TI.
3. **Assinatura digital tem muitas variações**: gov.br, ICP-Brasil, PAdES, CAdES, validação de longo prazo e assinatura
   feita fora do sistema. Confira tudo no servidor, e tenha uma **válvula de escape auditada** para o administrador
   (dispensa com motivo registrado).
4. **DANFE em PDF não tem padrão.** Cada emissor tem um leiaute. Sempre que possível, prefira o **XML** e use o PDF só
   como alternativa.
5. **Dados externos ficam incompletos**, como a planilha do WMS sem itens zerados. Preveja **cadastro manual** que não
   seja apagado nas reimportações.
6. **O fornecedor vê o mínimo**: só a própria NF, a situação atual e "Depósito" como interlocutor. Nada de vagas, nomes
   ou pendências internas.
7. **Tudo que muda a NF vai para o histórico**: quem, quando, de/para. Isso permitiu auditoria e o pacote final.
8. **Cálculos pesados vão para um cache**, como `nota_caixas`, para a fila e o gerencial ficarem rápidos.
9. **Manual dentro do sistema, atualizado a cada função nova.** Isso reduz o suporte.

---

## 7. Método de trabalho usado (como foi construído)

Cada função seguiu o mesmo ciclo, que pode ser repetido com qualquer agente de programação ou equipe:

1. **Pedido em linguagem natural** do administrador, com um exemplo real: o print da tela, o número da NF com problema,
   a regra do setor. Exemplo:
   > "alguns itens do estoque estão zerados (e não aparecem na planilha de estoque que mostra a caixa padrão) logo não
   > conseguimos fazer a correlação entre um e outro, habilite a possibilidade de podermos cadastrar manualmente um PI e
   > sua quantidade da caixa padrão CXP."
2. **Leitura do código existente** para encaixar a função no lugar certo, reaproveitando o que já existe.
3. **Migração nova**, se preciso. Depois, a **regra em `lib/`**, a **ação em `app/acoes/`** e a **tela**.
4. **Verificação** com o compilador TypeScript (`tsc`), o ESLint e o build do Next.
5. **Teste no navegador** (Playwright) com dados de teste, em largura de computador (1366 px) e de celular (390 px).
   Os dados de teste eram apagados no fim.
6. **Atualização do manual** (`app/(app)/manual/page.tsx`).
7. **Commit** com mensagem em português que explica o porquê. **Push na `main`** dispara o deploy na Vercel, e as
   migrações rodam no build.

Regras mantidas durante todo o projeto:

- nunca *force push*;
- segredos só nas variáveis da Vercel, nunca no código ou em conversa;
- nunca desligar validação de certificado ou TLS;
- respostas e textos do sistema em português.

---

## 8. Para reconstruir do zero (sem copiar o código)

Siga as fases da seção 4 **na mesma ordem**, porque cada uma depende da anterior:

1. **Fundação**: login, perfis, etapas configuráveis, cadastro pelo XML, fila e tramitação, histórico.
2. **Importação** dos dados antigos.
3. **Documentos gerados**: TAV, check-lists, laudo e parecer em PDF.
4. **Integração com o estoque**: catálogo, correlação e caixas.
5. **Documentos anexados com conferência de assinatura**, e depois a assinatura pelo sistema (Assinador SERPRO).
6. **Fechamento**: pacote final, NF Parcial, sob medida.
7. **Gestão**: gerencial, previsões, prioridades.
8. **Portal do fornecedor**: cadastro, agendamento, chat, grade e declarações.
9. **Ajustes de operação** conforme o uso real.

Use as frases "Motivo" e "Regra" de cada item da seção 4 como requisitos. As mensagens dos commits
(`git log --reverse`) detalham cada passo.
