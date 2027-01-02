# Recursos descontinuados

O que saiu do Orvya, o que ficou guardado e como apagar. Todas as migrations estão em `backend/database/migrations`.

## O que saiu

| Recurso | Saída | O que ficou |
| --- | --- | --- |
| Assinatura digital própria (envelopes, evidências, selo) | 11/2026, `2026_11_11_100000` | Tabelas no esquema `arquivo_descontinuado`; as vias assinadas continuam em Documentos. Hoje a assinatura é pelo [ODSign](odsign.md) |
| Certificado A1 do escritório | 11/2026, `2026_11_11_100000` | Registros no arquivo |
| Intimações eletrônicas individuais | 11/2026, `2026_11_11_100000` | Pesquisas no arquivo; as publicações recebidas continuam |
| WhatsApp por escritório (a primeira versão) | 11/2026 | Nada: nunca houve conexão. O [WhatsApp de hoje](whatsapp.md) é outro módulo, com tabelas próprias |
| Módulo Ops (agente e terminal do servidor) | 11/2026, `2026_11_22_140000` | Tabelas no arquivo, sem os segredos |
| Código por SMS no cadastro, no login e na senha | 11/2026, `2026_11_22_160000` | Tabelas sem uso novo |
| Análise com IA e créditos da análise | 12/2026, `2026_12_01_100000` | Nada: as tabelas foram apagadas. O segredo de justiça do processo e as faturas emitidas continuam |
| Assistente do atendimento e chat do site | 12/2026, `2026_12_01_110000` | Nada |
| Atendimento e WhatsApp da plataforma no Super Admin | 12/2026, `2026_12_08_190000` | O suporte passou para um sistema à parte |
| Do vínculo com o atendimento à parte: o servidor MCP, as ferramentas de processos, agenda, publicações e financeiro, o chat no Super Admin e os Super Admins como agentes | 12/2026, `2026_12_28_200000` | Nada: a tabela e as colunas do usuário foram apagadas. A auditoria continua. |
| Chat do atendimento (Libredesk) no app e no site, com o módulo `Atende` (ferramentas de conta e cobrança do assistente) | 12/2026 (31/12) | Nada: o Libredesk foi removido do servidor, sem cópia. A auditoria continua |
| Acordos pelo WhatsApp (ferramentas `fl_*` do assistente) | 12/2026, `2026_12_28_200000` | Nada: as tabelas foram apagadas. Os documentos assinados, as tarefas e as cobranças dos acordos feitos continuam, assim como a auditoria e o usuário técnico inativo que assina o histórico |

A IA de hoje é o **Orvya IA** (módulo `Captain`), com tabelas e código próprios.

## O arquivo `arquivo_descontinuado`

- O papel do app (`orvya_app`) não enxerga o esquema; o administrativo só lê e apaga.
- A rotina `discontinuedArchive.notice` avisa uma vez os administradores de cada escritório com dados guardados, por e-mail e no sino, e registra o prazo de 90 dias em `AvisoEscritorio`.
- Dentro do prazo, um administrador pede a exportação ao suporte, e o Super Admin a gera na conta do escritório. O ZIP sai sem segredos e sem os arquivos dos certificados A1. Se algum arquivo do escritório não puder ser lido, a exportação termina como **Incompleta**, e o `manifest.json` lista o que faltou (`missingFiles`).
- A exclusão definitiva de um escritório apaga também as linhas dele no arquivo.

## Expurgo

É manual e não tem volta: faça antes um [backup](../restauracao.md) e confira pedidos de exportação e de guarda por mais tempo.

```bash
docker compose run --rm --no-deps setup php artisan orvya:expurgar-arquivo-descontinuado
```

Sem opções, o comando só mostra as tabelas, os registros, os arquivos e o que ainda impede o expurgo. Para apagar, acrescente `--executar --confirmar=EXPURGAR`. Ele recusa enquanto houver escritório com dados sem aviso, prazo em curso ou exportação na fila. Os arquivos que algum documento usa, inclusive na lixeira, são mantidos.
