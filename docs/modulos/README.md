# Módulos do backend

Cada módulo fica em `backend/app/Modules/<Nome>`, registrado em `backend/app/Core/Modules.php`. O `routes.php` lista as rotas (todas sob `/api/v1`), o `Schemas.php` valida a entrada e o `<Nome>Module.php`, quando existe, declara jobs e rotinas. As telas ficam em `frontend/apps/web/src/modules`.

## Escritório

| Módulo | O que faz |
| --- | --- |
| `Workspace` | Área de trabalho: resumo, agenda e lembretes de quem entrou |
| `FirstSteps` | Primeiros passos: a página, o cartão do menu lateral e a entrada do app ([detalhes](primeiros-passos.md)) |
| `Contacts` | Contatos: cadastro, importação e exportação, mescla de repetidos, linha do tempo e avisos ao cliente ([detalhes](contatos.md)) |
| `Matters` | Processos e casos: partes, andamentos, relatórios, ações em lote e documentos do tribunal |
| `Consultations` | Atendimentos: cadastro, anotações, encerramento, reabertura e conversão em processo |
| `Activities` | Agenda: prazos, tarefas, audiências, listas, filas de equipe, feriados e recorrência ([tela do calendário](calendario.md)) |
| `Crm` | Quadro das atividades por status e o cadastro dos status do escritório ([detalhes](crm.md)) |
| `WhatsApp` | Números de WhatsApp do escritório, pela API oficial da Meta ou por QR Code, e as conversas da Caixa de entrada ([detalhes](whatsapp.md), [QR Code](whatsapp-qr.md)) |
| `Workflows` | Fluxos de trabalho: conjuntos de atividades com prazos encadeados |
| `Publications` | Publicações: pesquisas por nome e OAB, tratamento, vínculo com processo e importação |
| `Monitors` | Monitoramento de processos e busca por número ou OAB |
| `Documents` | Documentos, links e modelos com variáveis |
| `Drive` | [Google Drive](google-drive.md), [OneDrive](onedrive.md), [Dropbox](dropbox.md) e [Box](box.md) de cada pessoa: trazer e guardar arquivos e a pasta dos cadastros |
| `DocEditor` | Edição de .docx no visualizador, pelo ONLYOFFICE |
| `Odsign` | Assinatura digital pela conta ODSign do escritório ([detalhes](odsign.md)) |
| `OdsignConsole` | Administração do ODSign pelo Super Admin, o console dos dois apps ([detalhes](console-odsign.md)) |
| `Calculations` | Atualização de débitos e índices econômicos |
| `Rgps` | Cálculos previdenciários e a lista Meus cálculos ([detalhes](calculos-previdenciarios.md)) |
| `Billing` | Honorários, despesas reembolsáveis e o resumo deles |
| `Financial` | Contas, categorias, lançamentos, faturas e fluxo de caixa |
| `Charges` | Provedores de cobrança do escritório e a cópia local das cobranças |
| `Asaas` | Cobranças pelo Asaas do escritório e os webhooks do Asaas |
| `Efi` | Cobranças, extrato e certificado da Efí |
| `Dashboards` | Painéis de produtividade, estratégia e comparação |
| `Reports` | Exportações e impressões dos relatórios |
| `Messages` | Respostas rápidas das conversas do WhatsApp e histórico do antigo "Enviar mensagem" (o envio saiu das telas em 31/12/2026; as rotas atendem os aplicativos já instalados) |
| `Comments` | Comentários e quem acompanha cada registro |
| `History` | Histórico de alterações e volta a um valor anterior |
| `Tags` | Etiquetas |
| `SavedViews` | Visões salvas das listagens |
| `Search` | Busca geral e sugestões dos campos de escolha |
| `Trash` | Lixeira: restauração e expurgo depois do prazo |
| `Ical` | Agenda em formato iCal, por endereço com token |
| `Portal` | Portal do cliente |
| `Captain` | Orvya IA: [conversa e base de conhecimento](orvya-ia-chat.md), triagem de publicações, ferramentas e [base jurídica](../captain-base-juridica.md). O que ele consulta e altera no chat: [ações do Orvya IA](orvya-ia-acoes.md). Cada escritório pode usar a própria conta do [Claude](claude.md), e cada pessoa, o próprio [ChatGPT](chatgpt.md) |

## Conta, equipe e plano

As telas destes módulos e as configurações dos demais ficam em [Configurações](configuracoes.md).

| Módulo | O que faz |
| --- | --- |
| `Auth` | Cadastro, login (senha, Google, Apple e [Microsoft](login-microsoft.md)), convites, sessões e troca entre escritórios e o Portal do Cliente |
| `Me` | Perfil, foto, preferências e exclusão da conta |
| `Office` | Dados do escritório, membros, equipes e logotipo |
| `Alerts` | Avisos no sino, por e-mail e no celular; lixeira; eventos ao vivo ([detalhes](notificacoes.md)) |
| `Tenants` | Criação do escritório e limites do plano; usado pelos outros módulos, sem rotas |
| `Plans` | Catálogo de planos, preços e adicionais |
| `Coupons` | Cupons de desconto |
| `Subscription` | Assinatura do escritório: teste, contratação, troca de plano, faturas, cobrança de atraso e conciliação |

## Plataforma

| Módulo | O que faz |
| --- | --- |
| `Superadmin` | Super Admin: o Painel geral do servidor e, do Orvya, escritórios, usuários, equipe, integrações, comunicados, retenção e troca de versão |
| `SearchApi` | Buscas judiciais: configuração, saúde dos tribunais e rotinas que chamam o engine |
| `Email` | Envio, devoluções, descadastro e contatos do provedor de e-mail |
| `Marketing` | Origem dos cadastros, visitas do site e conversões de anúncios enviadas pelo servidor |
| `PublicSite` | API do site público ([detalhes](site-externo.md)) |
| `PublicTools` | Busca pública pela OAB, usada pelo site; sem rotas próprias |
| `Repository` | Git pelo painel, com o executor do perfil `review`; ferramenta de desenvolvimento |
| `Install` | Instalação inicial em `/install` |
| `Health` | Situação do serviço, configurações públicas e acompanhamento de jobs |
