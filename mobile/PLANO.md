# Plano do app

Levantamento feito no código do web e do servidor (versão 2.15.0) em 22/12/2026. A referência de telas, regras e visual é
o app web deste repositório.

## O que o levantamento mostrou

- O app Orvya já está na App Store do Brasil: versão 1.0.14, para iPhone e iPad, iOS 17 ou mais. A versão nova precisa ter
  número maior, manter o iPad (a loja recusa a atualização que o remove) e aceitar o iOS 17.
- O servidor já tem o que o iPhone precisa: entrada por senha, Apple e Google, aparelho para avisos e exclusão de conta.
- A sessão terminava depois de 12 horas sem uso, mesmo com "Manter conectado"; na `main`, já dura 30 dias. Quando ela
  termina, o app avisa e a entrada abre com o e-mail preenchido.
- Os avisos trazem endereços do web (`/app/...`). O app traduz cada um para a própria tela.
- Alguns textos vindos do servidor falam de assinatura, plano, aba e banco de dados, ou citam serviços de terceiros. O app
  troca esses textos por outros, neutros.

## Telas

### Prontas

| Área                  | Telas                                                                                                                                                                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Acesso                | Apresentação, entrada (senha, Apple, Google), recuperar a senha com código, Face ID, acesso bloqueado, conta sem escritório                                                                                                                                                  |
| Agenda e atividades   | A tela inicial: lista, semana e mês, filas da equipe, prazos um a um, aviso da plataforma, menu Adicionar, filtros, detalhe, criar e editar tarefa, evento, prazo e audiência, registro, repetição, concluir, cancelar, reagendar, trocar responsável, anexos, excluir       |
| Quadro de atividades  | "CRM" no menu. Colunas por status do escritório, pesquisa e filtros, mover pelo menu do cartão, adicionar na coluna, criar, editar, ordenar e excluir status                                                                                                                 |
| WhatsApp              | Aba Conversas, com o arranjo do WhatsApp de cada aparelho e as cores do Orvya: lista com pílulas de filtro, pesquisa e arquivadas, conversa com fotos, vídeos, documentos e voz, responder, reagir, encaminhar, modelos, respostas rápidas, sugestão da IA, dados do contato |
| Publicações           | Lista com visões e filtros, detalhe com destaques, vincular processo, criar atividades e concluir, dispensar, não é do escritório, seleção múltipla, nomes acompanhados                                                                                                      |
| Processos             | Lista, visões e filtros, detalhe (visão geral, andamentos, atividades, publicações, documentos, financeiro, mensagens, comentários), criar e editar por partes, andamento manual, recursos, desdobramentos, valores, apensos, etiquetas, seguir, histórico de alterações     |
| Atendimentos          | Lista, filtros, detalhe com registros e comentários, criar e editar, de quem é a vez, transformar em processo                                                                                                                                                                |
| Contatos              | Lista, filtros, ficha com todas as seções, criar e editar pessoa física e jurídica, aviso de repetido no cadastro, mensagens, notificações ao cliente, ligar, WhatsApp e e-mail (com um número conectado, a mensagem abre a conversa do Orvya)                               |
| Documentos            | Lista, filtros, abrir no visualizador do iPhone, enviar (arquivos, fotos, câmera), link, gerar a partir de modelo, editar, mostrar ao cliente, excluir                                                                                                                       |
| Assinatura digital    | Lista por situação, detalhe, histórico, reenviar, anular e excluir                                                                                                                                                                                                           |
| Financeiro            | Lançamentos, detalhe, criar e editar, transferência, baixa, anexos, faturas, contas, honorários, despesas, adiantamentos, cobranças com segunda via, carnê e nova cobrança                                                                                                   |
| Orvya IA              | Conversas, resposta em tempo real, fontes, documentos, confirmação de alterações, anexos, habilidades, cartões no processo, no contato e na publicação, várias alterações autorizadas de uma vez                                                                             |
| Notificações          | Lista por categoria, lidas e importantes, avisos no iPhone, sugestão de audiência, lixeira                                                                                                                                                                                   |
| Painéis               | Visão geral, gestão, estatísticas pessoais, comparativo e análise de atividades. Sem item no menu: abrem por um link                                                                                                                                                         |
| Perfil                | Dados, foto, senha, celular, contas conectadas, avisos por tipo, fuso, calendário, acessos, excluir conta                                                                                                                                                                    |
| Configurações         | Dados do escritório, usuários e acessos, equipes, etiquetas, feriados, Orvya IA                                                                                                                                                                                              |
| Busca geral e Suporte | Busca em tudo que o web busca; contato e ajuda, também sem item no menu                                                                                                                                                                                                      |

### Só no computador, por enquanto

| Área               | O que falta no app                                                                                                                                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Início             | Números do dia, resumo financeiro, calendário e visões de tarefas: no app, a Agenda em lista é a tela inicial                                                                                                                                        |
| Listas em geral    | Criar, renomear e ordenar visões salvas (as que existem abrem); agir em vários registros de uma vez, menos em Publicações e Notificações; lixeira; importar e exportar planilhas                                                                     |
| Processos          | Busca automática nos tribunais, fluxos de trabalho                                                                                                                                                                                                   |
| Contatos           | Juntar cadastros repetidos, dar acesso ao Portal do Cliente                                                                                                                                                                                         |
| Documentos         | Editar o texto dentro do app, cadastrar modelos                                                                                                                                                                                                      |
| Assinatura digital | Montar, copiar e corrigir envelopes; ligar a conta de assinaturas                                                                                                                                                                                    |
| Financeiro         | Totais do mês, dos honorários, das despesas e das cobranças, saldo somado das contas, gerar fatura com honorários e despesas, fluxo de caixa, cadastro de contas, categorias e centros de custo, nota fiscal, editar uma cobrança além do vencimento |
| Configurações      | Logotipo, dados para as peças, títulos padrão, integrações                     , base de conhecimento do Orvya IA, limpezas da conta                                                                                                                 |
| Acesso             | Aceitar convite, criar a senha pelo link do e-mail (o app usa o código do mesmo e-mail), conectar o Google                                                                                                                                           |
| Outros             | Cálculos, relatórios para impressão, arrastar atividades na agenda (o app usa Reagendar)                                                                                                                                                             |

### Fora do app

Painel de superadministrador, Portal do Cliente, cadastro de escritório (a apresentação abre o do navegador, quando ele está aberto), compra de plano ou de créditos (sem preço, botão
ou link de compra) e as páginas de integração.

## Decisões

| Assunto          | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base             | Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6. Versões conferidas pelo `expo-doctor`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Pastas           | `mobile/src` comum às plataformas; `mobile/ios` e `mobile/android` com os projetos nativos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Reaproveitamento | `packages/shared` (tipos, validações, permissões, datas), `packages/tokens` (cores e medidas) e os desenhos dos ícones de `packages/ui`, direto da fonte. As funções de data e formatação do web foram para `packages/shared`                                                                                                                                                                                                                                                                                                                                                          |
| Navegação        | O app abre na Agenda, em lista. Barra de abas solta sobre a tela (Agenda, Processos, Publicações, Orvya IA e Conversas); menu lateral, que abre da esquerda pelo botão ou puxando da borda, com a foto que abre Meu perfil no alto, as áreas do escritório e, no rodapé, ajustes, pesquisa e notificações; detalhes em pilha, com gesto de voltar; formulários e filtros em folhas; toda lista suspensa é o menu do próprio iPhone                                                                                                                                                     |
| Visual           | Cores de `packages/tokens` e ícones Lucide do catálogo do web; no Android, temas claro e escuro, que acompanham o aparelho; no iPhone e no iPad, sempre claro, com a cara dos Ajustes do iOS; fonte SF Pro, cantos e molas do iOS, blocos sem contorno, ícones pretos (brancos no escuro) e todos os botões em pílula, no mesmo branco dos blocos. No iPad deitado, o menu lateral fica fixo ao lado da tela. As regras estão em [VISUAL.md](VISUAL.md). O vidro do iOS 26 fica nos botões do alto das telas, das folhas e do menu, e na conversa do WhatsApp; no resto, branco sólido |
| Sessão           | O identificador da sessão fica no Keychain, só neste aparelho; Face ID opcional para abrir o app                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Dados            | Cada tela tem carregamento, vazio, erro e sem conexão. Nada do escritório é gravado no aparelho além do cache temporário de arquivos abertos e das mensagens de WhatsApp que ainda não saíram, apagadas na saída da conta                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Permissões       | As mesmas regras do web, de `packages/shared`, mais o que a API devolve em cada registro                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Documentos       | Visualizador nativo do iOS; nenhuma tela usa navegador embutido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## Android

| Assunto           | Decisão                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Loja              | Atualização do Orvya já publicado (`net.orvya.android`, 1.0.14): mesmo identificador, versão maior e Android 8.0 como mínimo. Nada foi enviado                                 |
| Tema escuro       | Acompanha o aparelho com o app aberto, sem montar as telas de novo: as cores são trocadas nos componentes das bibliotecas, por uma camada que só existe na montagem do Android |
| Privacidade       | Sessão cifrada só no aparelho, nada em backup nem na troca de aparelho, rede sem cache em disco e tela escondida nos apps recentes quando o bloqueio está ligado               |
| Bloqueio          | Biometria ou, na falta dela, a senha do aparelho. Antes do Android 13, esconder a tela também impede a captura de tela                                                         |
| Entrada           | Senha e Google, pelo fluxo do Android que o servidor já tem. Sem a Apple, que não tem fluxo para Android no servidor                                                           |
| Agenda do sistema | O Google Agenda só aceita um link no computador: o app copia o link e explica                                                                                                  |

O envio à loja é pelo workflow **App Android** (README, Enviar à Google Play). Falta o arquivo do Firebase, para os avisos.

## Testes e envio

- Testes automáticos do cliente da API, da sessão, das regras e das telas, com dados fictícios.
- O app é conferido contra o servidor real em ambiente local, com a base de demonstração, e no simulador do iPhone, com
  roteiros que percorrem as telas principais.
- O workflow `App móvel` roda tipos, lint, testes e simulador só quando `mobile/` ou os pacotes compartilhados mudam.
- O envio ao TestFlight sai pelo GitHub Actions ou pelo Codemagic, consulta a última versão e o último build e usa
  números maiores. Vai só para teste interno; à revisão da App Store, só pelo envio próprio, descrito no README.

## Mudanças no servidor

Nenhuma com este app. As três de que ele se beneficia já estão na `main` (sessão de 30 dias com "Manter conectado", exclusão
da conta criada só com a Apple e pesquisa de processos em modo de consulta), e ele funciona sem elas.

Ficam sugeridas, sem código: conectar a conta Google pelo próprio app; textos dos avisos sem nome de serviço de terceiros,
porque aparecem na tela bloqueada; e chave contra repetição na criação de registros, para uma rede ruim nunca duplicar.
