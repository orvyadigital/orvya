# Configurações

Tudo o que se configura no Orvya fica em `/app/config`, num menu só, na organização da Intercom (02/01/2027). "Configurações", no menu principal, abre o Início.

## Como é

- **Início** (`SettingsHome.tsx`): a pesquisa das configurações e um cartão por configuração, nos mesmos grupos do menu.
- **Menu secundário**: Início e grupos que abrem os itens no próprio lugar. Cada grupo tem o próprio ícone; o da página aberta já vem aberto, e abrir um recolhe o outro. O botão do cabeçalho recolhe o menu, e a escolha fica lembrada no navegador; abaixo de 1024 px, ele abre o menu numa gaveta. O alfinete de cada item o fixa no menu principal.
- **Página**: o título e as ações ficam no cabeçalho, preso no alto. Os formulários são cartões com a explicação à esquerda e os campos à direita; o Salvar fica no cabeçalho, apagado enquanto nada muda.
- **Nos módulos**, a engrenagem ("Gerenciar") leva às configurações do assunto.

## Grupos

| Grupo | Itens |
| --- | --- |
| Escritório | Geral, Usuários, Portal do cliente, Equipes, Feriados |
| Assinatura | Plano e faturas, Créditos do Orvya IA |
| Caixa de entrada | WhatsApp, Respostas rápidas |
| Processos e agenda | Publicações, Status do Kanban e os títulos de tarefas, eventos, prazos e audiências |
| Documentos | Modelos de documento, Peças e assinaturas, Assinatura digital |
| Financeiro | Contas, Categorias, Centros de custo, Faturamento |
| Orvya IA e automação | Funcionalidades, Quem pode usar, a base de conhecimento, Workflows |
| Integrações | Todas as integrações e a página de cada uma |
| Dados | Etiquetas, Importações e exportações |
| Pessoal | Meu perfil, Segurança da conta, Notificações, Agenda e fuso horário |

Cada pessoa vê só o que pode mudar; grupo vazio não aparece.

## No código

Em `frontend/apps/web/src`:

- `modules/admin/adminTabs.tsx`: a lista única dos itens, com endereço, permissão e termos da pesquisa. Serve ao menu, ao Início, à pesquisa e às fixações. **Configuração nova entra aqui.** A `key` é gravada na fixação de cada pessoa (`config/<key>`): não mudar.
- `modules/admin/AdminLayout.tsx`: a moldura. O item aberto vem do endereço, então serve também às páginas de outros módulos (plano, publicações, modelos, integrações, workflows, perfil).
- `modules/admin/AdminPage.tsx`: as páginas em `/app/config/<parte>` e os endereços antigos.
- `components/SideNav.tsx`: o menu secundário, também usado nos Relatórios.
- `components/SettingsSection.tsx`: o cartão (`SettingsSection`), a ação no cabeçalho (`SettingsActions`), o Salvar e Cancelar (`SettingsSave`) e a proteção do que a pessoa digita contra a atualização em segundo plano (`useFormSource`).
- `modules/admin/ManageSettings.tsx`: a engrenagem dos módulos e as configurações de cada um.

`/app/financial/settings?section=…` redireciona para `/app/config/finance/…`. O retorno da conexão com o Google e a Microsoft chega em `/app/profile/security`.
