# Arquitetura do Orvya

## Camadas

| Camada | Tecnologia | Onde |
| --- | --- | --- |
| API | Laravel 13 e PHP 8.4 em PHP-FPM (pool comum e pool de conexões longas) | `backend/` |
| Acesso a dados | Eloquent e SQL, com models gerados do `schema.prisma` | `backend/app/Models`, `backend/database/prisma/schema.prisma` |
| Banco | PostgreSQL 16 com RLS por escritório e pgvector | `backend/database/sql/rls.sql`, `backend/database/sql/migrations` e `backend/database/migrations` (as mais antigas e as que dependem delas: numa instalação nova, o SQL roda primeiro) |
| Filas e rotinas | Laravel Queue com Horizon; o Scheduler despacha cada rotina uma vez por ocorrência | `backend/app/Core/Jobs`, contêineres `horizon` e `scheduler` |
| Validação | `App\Core\Validation\Z`, com valores padrão e transformações, como o zod | `backend/app/Core/Validation` e o `Schemas.php` de cada módulo |
| Interface | React 19 e Vite; uma SPA para app, portal e Super Admin | `frontend/apps/web`, `frontend/packages/*` |
| Documentos | PDF e DOCX, sem regra de negócio | `services/engine` |
| Edição de .docx | ONLYOFFICE, servido em `/office/` na mesma origem do app | serviço `onlyoffice`, `backend/app/Modules/DocEditor` |
| Tribunais | DJEN, JUS.BR e portais dos tribunais, chamados e agendados pelo Laravel | `services/engine/src/modules/search-api` |
| Navegador | Chromium para os conectores que exigem navegador, numa rede só com o engine | `services/court-browser` |
| Tempo real | Relay SSE em Node; a autorização continua no PHP | `services/realtime` |
| Orvya IA | API da Anthropic, base de conhecimento com embeddings locais | `backend/app/Modules/Captain`, serviço `embeddings` |
| Arquivos | S3 compatível: o MinIO do Compose ou o bucket escolhido em Super Admin › Integrações. Na troca de bucket, a conexão anterior fica guardada até os arquivos dela serem copiados | `backend/app/Core/Services/StorageService.php` |

O site público e a central de ajuda ficam fora do app: veja [site e central de ajuda](modulos/site-externo.md).

## Decisões que valem para todo código novo

- **Papéis de banco.** `pgsql` (papel `orvya_app`, sujeito ao RLS), `admin` (`orvya_admin`, ignora o RLS) e `owner` (dono do esquema, para migrations). A conexão aplica o escritório do contexto antes de cada consulta (`PgConnection`), e o escopo global de `tenantId` soma a defesa na aplicação. Consultas do escritório usam `X::query()`; `X::admin()` só com `tenantId` explícito ou em tarefa da plataforma.
- **Contexto.** `Ctx` guarda o escritório, o usuário e a sessão da requisição ou do job. Tarefa sem requisição entra no escritório com `Ctx::runAsTenant`.
- **Esquemas `Z` em vez de Form Requests.** As respostas de erro seguem `{ path, message }` em português.
- **Node só para o que não tem equivalente em PHP.** A regra de negócio fica no PHP; o engine recebe os dados prontos.
- **Sem estado em memória por processo.** Cache e limites ficam no Redis.
- **Arquivo grande vai em partes.** O que pode não caber na memória sobe com `StorageService::upload`, que desfaz o envio se algo falhar, e desce com `StorageService::chunks`. É assim na exportação do escritório.
- **Integrações externas.** Credencial cifrada em Super Admin › Integrações ou no `.env`, chamada num serviço próprio, envio por job com novas tentativas e falha que não interrompe o fluxo principal. Exceções: cobrança no cartão nunca se repete sozinha, e e-mail que o provedor recebeu e não confirmou fica entre as falhas do Super Admin, para reenvio manual.
- **Regras repetidas mudam juntas.** Validação, datas e cálculos existem em PHP e em `frontend/packages/shared` (que o engine também usa); os testes de paridade comparam os dois lados.

## Filas

`JobsService` registra os jobs por nome, com tentativas, espera entre elas, deduplicação por `jobId` e retenção. Cada job roda no contexto do escritório e do usuário de quem o enfileirou, e a reserva é renovada enquanto ele roda.

- `orvya`: e-mails, webhooks e rotinas curtas (`HORIZON_PROCESSES` workers, padrão 4).
- `orvya-long`: jobs registrados com `JobsService::LONG`, como as rotinas dos tribunais, a exportação de escritório e as ações em lote (`HORIZON_LONG_PROCESSES`, padrão 2).

As rotinas são declaradas com `cron()` no `*Module.php` de cada módulo, no fuso `America/Sao_Paulo`.

## Tempo real

`GET /api/v1/events/stream` vai ao relay em Node, que assina o Redis e repassa os eventos às abas abertas. Cada pessoa tem até 30 conexões ao mesmo tempo em cada escritório; a que passa disso tenta de novo em 10 a 20 segundos. Se o relay não responder, o nginx volta ao stream em PHP, num pool separado.

O canal só avisa que algo mudou e não repete o que se perdeu. Na abertura da conexão e na volta de uma queda do Redis, o evento `ready` manda a tela reler, inclusive a conversa de WhatsApp aberta.

## Subida

O serviço `setup` roda `orvya:setup` a cada subida: migrations, RLS, bucket, catálogos globais e, fora de produção com `DEMO_SEED=true`, os dados fictícios. Os demais serviços do backend esperam por ele, e uma segunda preparação espera a primeira acabar. A troca de versão está em [publicação](publicacao.md).

Cada migration SQL entra inteira e junto com o registro dela, ou não entra. A exceção é o índice criado com `CONCURRENTLY`, que não aceita transação: num arquivo próprio, com um comando só e `IF NOT EXISTS`.
