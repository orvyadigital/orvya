# Acordos pelo WhatsApp

O assistente de WhatsApp do escritório consulta o devedor, prepara o acordo com as regras do escritório, manda o termo para assinatura digital e, depois de assinado, registra a tarefa e emite os boletos. As ferramentas `fl_*` são chamadas pelo sistema de atendimento, com chave própria, separada da das ferramentas `orvya_*`. O código fica em `backend/app/Modules/Agreements` e `frontend/apps/web/src/modules/agreements`.

Tudo o que chega no corpo é entrada não confiável: identidade, limites, autorização e situação são conferidos no servidor.

## Preparar e ligar

1. Na instalação, `php artisan agreements:prepare <id do escritório>` cria a configuração, desligada, e o usuário técnico "Assistente WhatsApp". Só o escritório preparado vê as telas e tem as ferramentas.
2. Em **Configurações › Integrações › Acordos pelo WhatsApp**, um administrador confere as regras e escolhe o modelo do termo, a conta dos boletos, o título da tarefa, a pessoa ou a equipe responsável e o número da caixa de entrada. A tela lista o que falta.
3. Na mesma tela, **Gerar chave** mostra a chave uma única vez: é ali que o dono a copia para o atendimento. O Orvya guarda só o resumo dela. **Revogar chave** corta o acesso na hora, sem mexer nas ferramentas `orvya_*`.
4. Para receber avisos, preencha o endereço e use **Gerar segredo dos avisos**, também mostrado uma única vez.
5. A chave geral, **Assistente faz acordos, envia para assinatura e emite boletos**, só liga com tudo configurado. Desligada, ficam as consultas.

O modelo do termo precisa das variáveis próprias `Valor_Total`, `Qtd_Parcelas`, `Valor_Parcela` e `Primeiro_Vencimento`. Também aceita `Valor_Total_Extenso`, `Valor_Parcela_Extenso`, `Vencimentos` e `WhatsApp`. O modelo descreve parcelas iguais e mensais, e por isso só elas são aceitas, mesmo com autorização.

Na parcela única, a frase do modelo que vai de "em `${Qtd_Parcelas}` parcelas" ao ponto final sai como "que será pago mediante boleto bancário encaminhado no ato da assinatura do presente acordo, com vencimento em `${Primeiro_Vencimento}`". Isso só acontece se o trecho falar em boleto e tiver o primeiro vencimento; escrito de outro jeito, o modelo sai como está.

## Chamada

`POST /api/atende/ferramentas/<nome>`, com corpo JSON e estes cabeçalhos:

| Cabeçalho | Uso |
| --- | --- |
| `Authorization` | `Bearer <chave>`, obrigatório |
| `X-Libredesk-Inbox-Id` | Obrigatório; precisa ser a caixa configurada |
| `X-Libredesk-Conversation-UUID` | Obrigatório; a identidade vale só na conversa em que foi confirmada |
| `X-Libredesk-Message-UUID` | Obrigatório para preparar e confirmar; a confirmação exige mensagem posterior à da prévia |
| `X-Libredesk-Contact-Phone` | Só dígitos, com 55. Permite mandar o link da assinatura para o número da própria conversa quando o cadastro não tem celular |

`X-Libredesk-Contact-Verified` não libera nada. Telefone escrito no corpo nunca é usado.

A resposta é sempre JSON: `{"ok": true, "resultado": {…}, "orientacao": "…"}`. A recusa por regra também é HTTP 200, com o código no começo de `erro`:

```json
{
  "ok": false,
  "erro": "FORA_DO_LIMITE: a primeira parcela vence em até 30 dias, no máximo em 25/01/2027. Ofereça as opções prontas ou use fl_pedir_autorizacao.",
  "orientacao": "Explique à pessoa com as suas palavras, sem inventar outro motivo nem prometer nada. …"
}
```

| Código | Quando |
| --- | --- |
| `IDENTIDADE_NAO_CONFIRMADA` | Dados que não conferem, tentativas esgotadas ou conversa sem confirmação |
| `NAO_ENCONTRADO` | Processo, prévia ou acordo que não é da pessoa da conversa ou não existe |
| `FORA_DO_LIMITE` | Parcelas, valores ou datas fora das regras |
| `PRECISA_AUTORIZACAO` | Já houve acordo não cumprido, ou há pedidos demais esperando |
| `ACORDO_EM_ANDAMENTO` | O processo já tem acordo em andamento |
| `AGUARDANDO_RESPOSTA_DO_DEVEDOR` | A confirmação veio na mesma mensagem da prévia |
| `ASSINATURA_PENDENTE` | A ação só vale depois da assinatura, ou o link acabou de sair |
| `PRECISA_EQUIPE` | Segredo de justiça, processo encerrado, parte com advogado, valor bloqueado, falta de celular |
| `INDISPONIVEL` | Ferramentas desligadas, configuração incompleta, pedido malformado ou falha |

Sem chave válida a resposta é 401, e com outra caixa de entrada, 403. Só falha de verdade responde 5xx. Toda ação pode ser repetida: a mesma prévia devolve o mesmo acordo, e a emissão tem uma chave por acordo e parcela.

## Ferramentas

### `fl_consultar_devedor`

Consulta: continua valendo com a chave geral desligada.

> Confirma quem é a pessoa e mostra os processos em que ela é cobrada, o valor à vista, os acordos e as opções de pagamento prontas. Use antes de qualquer outra ferramenta de acordo. Peça o CPF e, junto, o nome completo ou a data de nascimento. Ofereça só as opções que ela devolver.

```json
{
    "type": "object",
    "properties": {
        "cpf": {
            "type": "string",
            "description": "CPF informado pela pessoa.",
            "maxLength": 20
        },
        "nome_completo": {
            "type": "string",
            "description": "Nome completo, como a pessoa escreveu.",
            "maxLength": 200
        },
        "data_nascimento": {
            "type": "string",
            "description": "Data de nascimento, AAAA-MM-DD.",
            "maxLength": 10
        }
    },
    "required": [
        "cpf"
    ],
    "additionalProperties": false
}
```

Exemplo de resposta (nomes e números fictícios):

```json
{
  "ok": true,
  "resultado": {
    "identidade": "confirmada nesta conversa",
    "processos": [
      {
        "processo_id": "prc_1",
        "numero": "0000000-00.2026.8.16.0000",
        "credor": "Escola Exemplo",
        "vara_e_cidade": "1ª Vara Cível de Cidade Exemplo",
        "situacao": "em andamento",
        "valor_a_vista": "R$ 500,00",
        "valor_a_vista_centavos": 50000,
        "origem_do_valor": "valor da causa, sem atualização",
        "audiencia_marcada": null,
        "acordos": [],
        "autorizacoes": [],
        "pode_negociar": true,
        "opcoes": [
          {
            "parcelas": 1,
            "valor_parcela_centavos": 50000,
            "valor_parcela": "R$ 500,00",
            "total_centavos": 50000,
            "total": "R$ 500,00"
          },
          {
            "parcelas": 2,
            "valor_parcela_centavos": 27000,
            "valor_parcela": "R$ 270,00",
            "total_centavos": 54000,
            "total": "R$ 540,00"
          },
          {
            "parcelas": 3,
            "valor_parcela_centavos": 18000,
            "valor_parcela": "R$ 180,00",
            "total_centavos": 54000,
            "total": "R$ 540,00"
          }
        ],
        "primeira_parcela": {
          "a_partir_de": "2026-12-27",
          "ate": "2027-01-25"
        }
      }
    ],
    "valor_bloqueado": "o assistente não informa nem negocia valor bloqueado: é com a equipe"
  },
  "orientacao": "Ofereça só as opções devolvidas, sem mudar valores. …"
}
```

Com `pode_negociar` falso, `motivo` começa por um dos códigos de recusa. A confirmação vale para a conversa: as outras ferramentas dependem dela.

Recusas: `IDENTIDADE_NAO_CONFIRMADA`, `NAO_ENCONTRADO`, `PRECISA_EQUIPE`. CPF inexistente e dado que não confere recebem a mesma resposta, e as tentativas do dia são limitadas.

### `fl_preparar_acordo`

Ação: para com a chave geral desligada.

> Confere uma proposta de acordo e devolve a prévia, com total, parcelas e vencimentos. Não cria nem envia nada. Use as parcelas de uma opção pronta, com os vencimentos no mesmo dia de cada mês. Mostre a prévia inteira e pergunte se a pessoa confirma.

```json
{
    "type": "object",
    "properties": {
        "processo_id": {
            "type": "string",
            "description": "Id do processo, de fl_consultar_devedor.",
            "maxLength": 60
        },
        "parcelas": {
            "type": "array",
            "description": "As parcelas, na ordem. À vista é uma parcela só.",
            "maxItems": 24,
            "items": {
                "type": "object",
                "required": [
                    "vencimento",
                    "valor_centavos"
                ],
                "additionalProperties": false,
                "properties": {
                    "vencimento": {
                        "type": "string",
                        "description": "Vencimento, AAAA-MM-DD.",
                        "maxLength": 10
                    },
                    "valor_centavos": {
                        "type": "integer",
                        "description": "Valor da parcela em centavos: R$ 180,00 é 18000."
                    }
                }
            }
        },
        "liberar_bloqueado": {
            "type": "boolean",
            "description": "true só se a pessoa quer usar valor bloqueado no processo; nesse caso, a equipe assume."
        }
    },
    "required": [
        "processo_id",
        "parcelas",
        "liberar_bloqueado"
    ],
    "additionalProperties": false
}
```

Exemplo de resposta:

```json
{
  "ok": true,
  "resultado": {
    "feito": false,
    "previa_id": "prv_1",
    "processo_id": "prc_1",
    "processo": "0000000-00.2026.8.16.0000",
    "total": "R$ 540,00",
    "quantidade_de_parcelas": 3,
    "parcelas": [
      {
        "vencimento": "2027-01-14",
        "valor_centavos": 18000,
        "valor": "R$ 180,00"
      },
      {
        "vencimento": "2027-02-14",
        "valor_centavos": 18000,
        "valor": "R$ 180,00"
      },
      {
        "vencimento": "2027-03-14",
        "valor_centavos": 18000,
        "valor": "R$ 180,00"
      }
    ],
    "link_da_assinatura": "vai para o WhatsApp com final 0000",
    "para_assinar": "CPF e foto do documento oficial, frente e verso"
  },
  "orientacao": "Mostre à pessoa o total, as parcelas e os vencimentos e pergunte se confirma. …"
}
```

A prévia vale por 30 minutos. Recusas: `FORA_DO_LIMITE`, `PRECISA_AUTORIZACAO`, `ACORDO_EM_ANDAMENTO`, `PRECISA_EQUIPE`, `NAO_ENCONTRADO`.

### `fl_confirmar_acordo`

Ação: para com a chave geral desligada.

> Gera o termo e manda o link da assinatura pelo WhatsApp. Use só depois que a pessoa responder, em outra mensagem, que confirma a prévia. Chamar de novo com a mesma prévia devolve o mesmo acordo.

```json
{
    "type": "object",
    "properties": {
        "previa_id": {
            "type": "string",
            "description": "Id da prévia, de fl_preparar_acordo.",
            "maxLength": 60
        }
    },
    "required": [
        "previa_id"
    ],
    "additionalProperties": false
}
```

A resposta sai na hora, com o acordo em preparo; o termo e o link seguem em segundo plano:

```json
{
  "ok": true,
  "resultado": {
    "feito": true,
    "acordo_id": "aco_1",
    "feito_por": "assistente",
    "situacao": "em preparo",
    "total": "R$ 540,00",
    "parcelas": [
      {
        "numero": 1,
        "vencimento": "2027-01-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      },
      {
        "numero": 2,
        "vencimento": "2027-02-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      },
      {
        "numero": 3,
        "vencimento": "2027-03-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      }
    ],
    "processo_id": "prc_1"
  },
  "orientacao": "O termo está sendo preparado, e o link da assinatura chega em instantes pelo WhatsApp. …"
}
```

A mensagem do cabeçalho `X-Libredesk-Message-UUID` precisa ser outra que não a da prévia. Recusas: `AGUARDANDO_RESPOSTA_DO_DEVEDOR`, `NAO_ENCONTRADO`, `ACORDO_EM_ANDAMENTO`, `FORA_DO_LIMITE`.

### `fl_situacao_acordo`

Consulta: continua valendo com a chave geral desligada.

> Mostra se o acordo está em preparo, aguardando assinatura, assinado, recusado, expirado ou cancelado, e como estão as parcelas e os boletos. Informe acordo_id ou processo_id.

```json
{
    "type": "object",
    "properties": {
        "acordo_id": {
            "type": "string",
            "description": "Id do acordo.",
            "maxLength": 60
        },
        "processo_id": {
            "type": "string",
            "description": "Id do processo.",
            "maxLength": 60
        }
    },
    "required": [],
    "additionalProperties": false
}
```

Exemplo de resposta de um acordo assinado:

```json
{
  "ok": true,
  "resultado": {
    "acordo_id": "aco_1",
    "feito_por": "assistente",
    "situacao": "assinado",
    "total": "R$ 540,00",
    "parcelas": [
      {
        "numero": 1,
        "vencimento": "2027-01-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      },
      {
        "numero": 2,
        "vencimento": "2027-02-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      },
      {
        "numero": 3,
        "vencimento": "2027-03-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      }
    ],
    "processo_id": "prc_1",
    "assinado_em": "27/12/2026 10:15",
    "registro_na_equipe": "feito",
    "boletos": "prontos",
    "arquivo_do_acordo": "doc_1"
  }
}
```

Situações: em preparo, aguardando assinatura, assinado, assinado e quitado, assinado e não cumprido, recusado, expirado, cancelado. Recusas: `NAO_ENCONTRADO`.

### `fl_reenviar_assinatura`

Ação: para com a chave geral desligada.

> Manda de novo o link da assinatura para o mesmo WhatsApp. No máximo uma vez a cada 15 minutos, e só enquanto não foi assinado.

```json
{
    "type": "object",
    "properties": {
        "acordo_id": {
            "type": "string",
            "description": "Id do acordo.",
            "maxLength": 60
        }
    },
    "required": [
        "acordo_id"
    ],
    "additionalProperties": false
}
```

Exemplo de resposta:

```json
{
  "ok": true,
  "resultado": {
    "feito": true,
    "acordo_id": "aco_1",
    "link_da_assinatura": "reenviado para o WhatsApp com final 0000"
  }
}
```

Recusas: `ASSINATURA_PENDENTE`, `NAO_ENCONTRADO`. `ASSINATURA_PENDENTE` aqui quer dizer que o link acabou de sair ou ainda está sendo preparado.

### `fl_boletos`

Consulta: continua valendo com a chave geral desligada.

> Mostra as parcelas do acordo assinado e o id do PDF único com os boletos. Serve também para a segunda via. Só depois da assinatura.

```json
{
    "type": "object",
    "properties": {
        "acordo_id": {
            "type": "string",
            "description": "Id do acordo.",
            "maxLength": 60
        }
    },
    "required": [
        "acordo_id"
    ],
    "additionalProperties": false
}
```

Exemplo de resposta:

```json
{
  "ok": true,
  "resultado": {
    "acordo_id": "aco_1",
    "processo_id": "prc_1",
    "boletos": "prontos",
    "arquivo_id": "doc_2",
    "parcelas": [
      {
        "numero": 1,
        "vencimento": "2027-01-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      },
      {
        "numero": 2,
        "vencimento": "2027-02-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      },
      {
        "numero": 3,
        "vencimento": "2027-03-14",
        "valor": "R$ 180,00",
        "valor_centavos": 18000,
        "situacao": "pendente"
      }
    ]
  }
}
```

`boletos` é `prontos`, `em preparo` ou `atrasados, a equipe foi avisada`; `arquivo_id` só vem com eles prontos. Recusas: `ASSINATURA_PENDENTE`, `NAO_ENCONTRADO`.

### `fl_pedir_autorizacao`

Ação: para com a chave geral desligada.

> Pede à equipe um acordo fora das opções prontas. Só abre o pedido: não autoriza nada. Use quando a pessoa quer outra condição ou já descumpriu um acordo. O mesmo pedido não abre outro.

```json
{
    "type": "object",
    "properties": {
        "processo_id": {
            "type": "string",
            "description": "Id do processo, de fl_consultar_devedor.",
            "maxLength": 60
        },
        "parcelas": {
            "type": "array",
            "description": "As parcelas, na ordem. À vista é uma parcela só.",
            "maxItems": 24,
            "items": {
                "type": "object",
                "required": [
                    "vencimento",
                    "valor_centavos"
                ],
                "additionalProperties": false,
                "properties": {
                    "vencimento": {
                        "type": "string",
                        "description": "Vencimento, AAAA-MM-DD.",
                        "maxLength": 10
                    },
                    "valor_centavos": {
                        "type": "integer",
                        "description": "Valor da parcela em centavos: R$ 180,00 é 18000."
                    }
                }
            }
        },
        "motivo": {
            "type": "string",
            "description": "O que a pessoa explicou, em uma ou duas frases.",
            "maxLength": 500
        }
    },
    "required": [
        "processo_id",
        "parcelas",
        "motivo"
    ],
    "additionalProperties": false
}
```

Exemplo de resposta:

```json
{
  "ok": true,
  "resultado": {
    "pedido_id": "ped_1",
    "processo_id": "prc_1",
    "situacao": "esperando a equipe decidir"
  },
  "orientacao": "Diga que a equipe vai analisar, sem prometer resposta nem prazo. Não trate o pedido como aceito."
}
```

A equipe aprova, recusa ou aprova com outra condição. A condição aprovada aparece em `autorizacoes`, de `fl_consultar_devedor`, com as parcelas exatas e o prazo; vale para um acordo só. Recusas: `FORA_DO_LIMITE`, `ACORDO_EM_ANDAMENTO`, `PRECISA_AUTORIZACAO`, `PRECISA_EQUIPE`, `NAO_ENCONTRADO`. `PRECISA_AUTORIZACAO` aqui quer dizer que já há pedidos demais esperando.

### `fl_registrar_informacao`

Ação: para com a chave geral desligada.

> Anota no acordo algo que a pessoa disse, como que já pagou ou que vai atrasar, para a equipe ler. Não muda parcela, valor nem vencimento e não dá baixa.

```json
{
    "type": "object",
    "properties": {
        "acordo_id": {
            "type": "string",
            "description": "Id do acordo.",
            "maxLength": 60
        },
        "texto": {
            "type": "string",
            "description": "O que registrar, em uma ou duas frases.",
            "maxLength": 500
        }
    },
    "required": [
        "acordo_id",
        "texto"
    ],
    "additionalProperties": false
}
```

Exemplo de resposta:

```json
{
  "ok": true,
  "resultado": {
    "feito": true,
    "acordo_id": "aco_1",
    "registrado": "nas anotações do acordo, para a equipe ler"
  }
}
```

Recusas: `NAO_ENCONTRADO`, `PRECISA_EQUIPE`. `PRECISA_EQUIPE` é o limite de anotações do dia.

## Cobrança das parcelas

O próprio atendimento chama estas duas ferramentas para conferir os pagamentos depois de cada vencimento. Não as cadastre para o assistente. Elas dispensam a identificação da pessoa, que já venceu, e só valem para acordo confirmado na mesma conversa. Cada cobrança enviada é anotada na tarefa do acordo com `fl_registrar_informacao`.

### `fl_acompanhar_acordo`

Consulta: continua valendo com a chave geral desligada.

> Situação do acordo e das parcelas, com o nome do devedor no cadastro, para a cobrança de parcela em atraso.

```json
{
    "type": "object",
    "properties": {
        "acordo_id": {
            "type": "string",
            "description": "Id do acordo.",
            "maxLength": 60
        }
    },
    "required": [
        "acordo_id"
    ],
    "additionalProperties": false
}
```

A resposta é a de `fl_situacao_acordo`, com `devedor` a mais. Recusa: `NAO_ENCONTRADO`.

### `fl_acordo_inadimplente`

Ação: para com a chave geral desligada.

> Abre a tarefa de execução do acordo com parcela vencida, com o relato das cobranças. Chamar de novo não abre outra.

```json
{
    "type": "object",
    "properties": {
        "acordo_id": {
            "type": "string",
            "description": "Id do acordo.",
            "maxLength": 60
        },
        "relato": {
            "type": "string",
            "description": "As tentativas de cobrança e as respostas da pessoa.",
            "maxLength": 8000
        }
    },
    "required": [
        "acordo_id",
        "relato"
    ],
    "additionalProperties": false
}
```

A tarefa "Executar acordo inadimplente" fica no processo do acordo, para o dia da chamada, com a pessoa ou a equipe responsável pelos acordos. `tarefa` volta como `criada` ou `já existia`. Nenhum boleto é cancelado: isso é da equipe. Recusa: `NAO_ENCONTRADO`, também quando não há parcela vencida em aberto.

## Arquivos

`GET /api/atende/arquivos/<id>`, com a mesma chave e a mesma caixa de entrada, devolve o PDF do acordo assinado (`arquivo_do_acordo`) ou dos boletos (`arquivo_id`). Qualquer outro documento do escritório responde 404, e não há link público.

## Avisos ao atendimento

Quando algo acontece fora da conversa, o Orvya faz um `POST` no endereço configurado:

```json
{
  "evento_id": "evt_1",
  "evento": "boletos_prontos",
  "ocorrido_em": "2026-12-27T13:15:00Z",
  "conversa_uuid": "00000000-0000-0000-0000-000000000000",
  "acordo_id": "aco_1",
  "processo_id": "prc_1"
}
```

| Evento | Quando |
| --- | --- |
| `acordo_assinado` | A pessoa assinou |
| `acordo_recusado` | A pessoa recusou a assinatura |
| `acordo_expirado` | O prazo da assinatura acabou |
| `boletos_prontos` | O PDF com todos os boletos pode ser baixado |
| `boletos_falharam` | A emissão falhou três vezes; o Orvya segue tentando e avisou a equipe |
| `parcela_paga` | Uma parcela foi paga; um aviso por parcela |
| `autorizacao_decidida` | A equipe decidiu um pedido; `acordo_id` vem nulo |

O aviso não leva nome, CPF nem valor: consulte `fl_situacao_acordo`, `fl_boletos` ou `fl_consultar_devedor`. O acordo anulado pela equipe não gera aviso, e aparece como cancelado na consulta.

`X-Orvya-Timestamp` traz o horário em segundos e `X-Orvya-Signature`, o HMAC-SHA256 em hexadecimal de `<horário>.<corpo>`, com o segredo dos avisos e o corpo exatamente como chegou. Recuse assinatura que não confere e horário com mais de cinco minutos.

Responda 2xx em até 10 segundos. Outra resposta, ou nenhuma, faz o Orvya repetir em intervalos crescentes por 24 horas, com o mesmo `evento_id`: guarde-o para não tratar o aviso duas vezes. Redirecionamento não é seguido, e o endereço precisa ser público e `https`.

## No processo

A visão geral do processo mostra os acordos feitos pelo assistente e as autorizações. Quem edita o processo marca ali que a parte devedora tem advogado, o que impede a negociação. Coordenadores e administradores decidem os pedidos, autorizam uma condição sem pedido e cancelam autorização ainda não usada.

## Depois da assinatura

`AgreementSteps` faz uma etapa por vez e guarda onde parou: baixa o termo assinado, cria as duas tarefas com o PDF, emite um boleto por parcela, junta todos num arquivo e o anexa às duas. A primeira tarefa, com o título escolhido na configuração, acompanha os pagamentos; a segunda, "Protocolo de acordo", vence no dia da assinatura. As duas ficam no processo e com a pessoa ou a equipe responsável pelos acordos. Se o emissor não responde, o Orvya procura a cobrança antes de emitir de novo; sem certeza, não emite e avisa a equipe. Na terceira falha da mesma etapa a equipe é avisada, e as tentativas continuam.
