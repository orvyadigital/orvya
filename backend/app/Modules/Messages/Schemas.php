<?php

namespace App\Modules\Messages;

use App\Core\Validation\Schema;
use App\Core\Validation\Z;

/** Validação das mensagens ao cliente e dos modelos. */
final class Schemas
{
    /** TEMPLATE: modelo com assunto e texto; QUICK: resposta rápida, só o texto. */
    public const KINDS = ['TEMPLATE', 'QUICK'];

    public const MAX_TEMPLATES = 200;

    public const MAX_SUBJECT = 200;

    public const MAX_EMAIL_BODY = 5000;

    /** Resposta rápida: cabe numa mensagem da conversa, com folga para os dados do cliente. */
    public const MAX_QUICK_BODY = 4000;

    /** O texto vai no endereço do wa.me: longo demais, o aplicativo corta. */
    public const MAX_WHATSAPP_BODY = 2000;

    private static function shortcut(): Schema
    {
        return Z::string('Obrigatório')->trim()->max(25, 'Máximo de 25 caracteres')->regex('/^[\p{L}\p{N}_.-]+$/uD', 'Use letras, números, hífen, ponto ou sublinhado, sem espaço.');
    }

    /** Resposta rápida cadastrada pela conversa. `removeAttachment` = "1" tira o anexo guardado. */
    public static function quickReply(): Schema
    {
        return Z::object([
            'shortcut' => self::shortcut(),
            'body' => Z::string()->trim()->max(self::MAX_QUICK_BODY, 'Máximo de 4.000 caracteres')->default(''),
            'removeAttachment' => Z::string()->max(1)->optional()->nullable(),
        ]);
    }

    public static function template(): Schema
    {
        return Z::object([
            'kind' => Z::enum(self::KINDS)->default('TEMPLATE'),
            'name' => Z::string('Obrigatório')->trim()->min(1, 'Obrigatório')->max(80, 'Máximo de 80 caracteres'),
            'subject' => Z::string()->trim()->max(self::MAX_SUBJECT, 'Máximo de '.self::MAX_SUBJECT.' caracteres')->optional()->nullable(),
            // Em branco, só na resposta rápida com anexo: quem confere é o serviço.
            'body' => Z::string('Obrigatório')->trim()->max(self::MAX_EMAIL_BODY, 'Máximo de '.self::MAX_EMAIL_BODY.' caracteres'),
            // Só na resposta rápida. Quem não o envia (apps e telas anteriores) não apaga o que está salvo.
            'shortcut' => self::shortcut()->optional()->nullable(),
        ])->refine(static fn ($v) => $v['kind'] !== 'QUICK' || mb_strlen($v['body']) <= self::MAX_QUICK_BODY, ['path' => ['body'], 'message' => 'Máximo de 4.000 caracteres']);
    }

    public static function listQuery(): Schema
    {
        return Z::object([
            'contactId' => Z::string()->min(1)->optional(),
            'matterId' => Z::string()->min(1)->optional(),
            // Sem `limit`, as 200 mais recentes em lista (clientes antigos); com ele, página `{ items, nextCursor, total }`.
            'limit' => Z::coerceNumber()->int()->min(1)->max(100)->optional(),
            'cursor' => Z::string()->optional(),
        ])->refine(static fn ($v) => ! empty($v['contactId']) || ! empty($v['matterId']), 'Informe o contato ou o processo.');
    }

    public static function contextQuery(): Schema
    {
        return Z::object([
            'contactId' => Z::string('Obrigatório')->min(1, 'Obrigatório'),
            'matterId' => Z::string()->min(1)->optional(),
        ]);
    }

    /** Variáveis trocadas pelos dados do cliente e do processo, para a pessoa revisar antes de enviar. */
    public static function render(): Schema
    {
        return Z::object([
            'contactId' => Z::string('Obrigatório')->min(1, 'Obrigatório'),
            'matterId' => Z::string()->min(1)->optional()->nullable(),
            'subject' => Z::string()->max(self::MAX_SUBJECT * 2)->optional()->nullable(),
            'body' => Z::string()->max(self::MAX_EMAIL_BODY * 2)->default(''),
        ]);
    }

    public static function email(): Schema
    {
        return Z::object([
            'contactId' => Z::string('Obrigatório')->min(1, 'Obrigatório'),
            'matterId' => Z::string()->min(1)->optional()->nullable(),
            'templateId' => Z::string()->min(1)->optional()->nullable(),
            'to' => Z::string('Escolha o e-mail')->trim()->toLowerCase()->min(1, 'Escolha o e-mail')->email('E-mail inválido.'),
            'subject' => Z::string('Obrigatório')->trim()->min(1, 'Obrigatório')->max(self::MAX_SUBJECT, 'Máximo de '.self::MAX_SUBJECT.' caracteres'),
            'body' => Z::string('Obrigatório')->trim()->min(1, 'Obrigatório')->max(self::MAX_EMAIL_BODY, 'Máximo de '.self::MAX_EMAIL_BODY.' caracteres'),
        ]);
    }

    public static function whatsapp(): Schema
    {
        return Z::object([
            'contactId' => Z::string('Obrigatório')->min(1, 'Obrigatório'),
            'matterId' => Z::string()->min(1)->optional()->nullable(),
            'templateId' => Z::string()->min(1)->optional()->nullable(),
            'to' => Z::string('Escolha o telefone')->trim()->min(1, 'Escolha o telefone'),
            'body' => Z::string('Obrigatório')->trim()->min(1, 'Obrigatório')->max(self::MAX_WHATSAPP_BODY, 'Máximo de '.self::MAX_WHATSAPP_BODY.' caracteres'),
        ]);
    }

    public static function optIn(): Schema
    {
        return Z::object(['contactId' => Z::string('Obrigatório')->min(1, 'Obrigatório')]);
    }
}
