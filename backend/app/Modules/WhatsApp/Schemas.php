<?php

namespace App\Modules\WhatsApp;

use App\Core\Validation\Schema;
use App\Core\Validation\Z;
use App\Modules\Tags\Schemas as TagSchemas;
use App\Modules\WhatsApp\Qr\GroupsService;

/** Validação do WhatsApp no CRM e da configuração da plataforma. */
final class Schemas
{
    private static function id(string $message = 'Obrigatório'): Schema
    {
        return Z::string($message)->trim()->min(1, $message)->max(60, $message);
    }

    /** Identificador numérico da Meta. */
    private static function metaId(): Schema
    {
        return Z::string()->trim()->regex('/^\d{5,25}$/D', 'Identificador inválido.');
    }

    /** Criado na tela, um por mensagem: o mesmo valor não envia duas vezes. */
    private static function clientId(): Schema
    {
        return Z::string('Obrigatório')->regex('/^[A-Za-z0-9-]{8,64}$/D', 'Identificador inválido.');
    }

    public static function connect(): Schema
    {
        return Z::object([
            'code' => Z::string('Obrigatório')->trim()->min(10, 'Autorização inválida.')->max(4000, 'Autorização inválida.'),
            'phoneNumberId' => self::metaId()->optional()->nullable(),
            'wabaId' => self::metaId()->optional()->nullable(),
            'businessId' => self::metaId()->optional()->nullable(),
        ]);
    }

    public static function pin(): Schema
    {
        return Z::object(['pin' => Z::string('Informe o PIN.')->trim()->regex('/^\d{6}$/D', 'O PIN tem 6 números.')]);
    }

    public static function connection(): Schema
    {
        return Z::object([
            'name' => Z::string()->trim()->min(1, 'Obrigatório')->max(60, 'Máximo de 60 caracteres')->optional(),
            'accessMode' => Z::enum(['ALL', 'SELECTED'])->optional(),
            'userIds' => Z::array(self::id())->max(500)->optional(),
            'teamIds' => Z::array(self::id())->max(200)->optional(),
            'aiMode' => Z::enum(['OFF', 'SUGGEST', 'AUTO'])->optional(),
            'aiAssistantId' => self::id()->optional()->nullable(),
            // Só no modo QR.
            'groupsEnabled' => Z::boolean()->optional(),
        ]);
    }

    /** Conectar por QR Code: sem o aceite do risco, não começa. */
    public static function qrStart(): Schema
    {
        return Z::object([
            'accepted' => Z::boolean()->refine(static fn ($v) => $v === true, 'Leia os riscos e marque que está ciente.'),
            'groups' => Z::boolean()->optional(),
            'connectionId' => self::id()->optional()->nullable(),
        ]);
    }

    public static function qrCode(): Schema
    {
        return Z::object(['phone' => Z::string('Informe o celular com DDD.')->trim()->min(8, 'Informe o celular com DDD.')->max(40, 'Informe o celular com DDD.')]);
    }

    public static function listQuery(): Schema
    {
        return Z::object([
            'box' => Z::enum(['MINE', 'UNASSIGNED', 'UNREAD', 'FAVORITES', 'GROUPS', 'MENTIONS', 'CREATED', 'PRIORITY', 'SNOOZED', 'ALL', 'CLOSED', 'ANY'])->default('ALL'),
            // Situação dentro da caixa; sem ela, as abertas.
            'status' => Z::enum(['OPEN', 'SNOOZED', 'CLOSED'])->optional(),
            'sort' => Z::enum(['RECENT', 'OLDEST', 'WAITING', 'STARTED', 'PRIORITY'])->optional(),
            'assignedToId' => self::id()->optional(),
            'teamId' => self::id()->optional(),
            'tagId' => self::id()->optional(),
            'q' => Z::string()->trim()->max(100)->optional(),
            'connectionId' => self::id()->optional(),
            'contactId' => self::id()->optional(),
            'matterId' => self::id()->optional(),
            'cursor' => Z::string()->optional(),
        ]);
    }

    public static function messagesQuery(): Schema
    {
        return Z::object(['before' => self::id()->optional(), 'notices' => Z::enum(['1'])->optional()]);
    }

    /** Endereço de uma pessoa ou o de todos. */
    private static function participantId(): Schema
    {
        return Z::string('Obrigatório')->regex('/^\d{5,30}@(c\.us|lid)$/D', 'Pessoa inválida.');
    }

    private static function phones(): Schema
    {
        return Z::array(Z::string()->trim()->min(8, 'Informe o celular com DDD.')->max(40, 'Informe o celular com DDD.'))->min(1, 'Escolha pelo menos uma pessoa.')->max(GroupsService::MAX_PEOPLE, 'Escolha até '.GroupsService::MAX_PEOPLE.' pessoas por vez.');
    }

    private static function subject(): Schema
    {
        return Z::string('Dê um nome ao grupo.')->trim()->min(1, 'Dê um nome ao grupo.')->max(100, 'Máximo de 100 caracteres');
    }

    public static function newGroup(): Schema
    {
        return Z::object(['connectionId' => self::id('Escolha o número do escritório'), 'subject' => self::subject(), 'phones' => self::phones()]);
    }

    public static function group(): Schema
    {
        return Z::object([
            'subject' => self::subject()->optional(),
            'description' => Z::string()->trim()->max(2048, 'Máximo de 2.048 caracteres')->optional(),
            'infoAdminsOnly' => Z::boolean()->optional(),
            'messagesAdminsOnly' => Z::boolean()->optional(),
            'membersCanAdd' => Z::boolean()->optional(),
            'membersCanShareHistory' => Z::boolean()->optional(),
            'approvalRequired' => Z::boolean()->optional(),
        ]);
    }

    public static function groupPeople(): Schema
    {
        return Z::object(['phones' => self::phones()]);
    }

    public static function groupPerson(): Schema
    {
        return Z::object(['id' => self::participantId(), 'action' => Z::enum(['remove', 'promote', 'demote'])]);
    }

    public static function groupRequest(): Schema
    {
        return Z::object(['id' => self::participantId(), 'approve' => Z::boolean()]);
    }

    public static function start(): Schema
    {
        return Z::object([
            'connectionId' => self::id('Escolha o número do escritório'),
            'phone' => Z::string('Informe o celular com DDD.')->trim()->min(8, 'Informe o celular com DDD.')->max(40, 'Informe o celular com DDD.'),
            'contactId' => self::id()->optional()->nullable(),
        ]);
    }

    public static function conversation(): Schema
    {
        return Z::object([
            'assignedToId' => self::id()->optional()->nullable(),
            'status' => Z::enum(['OPEN', 'CLOSED'])->optional(),
            'contactId' => self::id()->optional()->nullable(),
            'matterId' => self::id()->optional()->nullable(),
            'ai' => Z::boolean()->optional(),
            'priority' => Z::boolean()->optional(),
            // Nulo: a conversa volta às caixas agora.
            'snoozedUntil' => Z::isoDatetime(['offset' => true])->optional()->nullable(),
        ]);
    }

    public static function note(): Schema
    {
        return Z::object([
            'body' => Z::string('Escreva a nota.')->trim()->min(1, 'Escreva a nota.')->max(5000, 'Máximo de 5.000 caracteres'),
            'mentionIds' => Z::array(self::id())->max(50)->optional(),
        ]);
    }

    /** O que cada pessoa marca na conversa. `mute` nulo volta a notificar. */
    public static function state(): Schema
    {
        return Z::object([
            'pinned' => Z::boolean()->optional(),
            'favorite' => Z::boolean()->optional(),
            'unread' => Z::boolean()->optional(),
            'mute' => Z::enum(['HOURS_8', 'WEEK', 'ALWAYS'])->optional()->nullable(),
        ]);
    }

    public static function lists(): Schema
    {
        return Z::object(['tagIds' => Z::array(self::id())->max(TagSchemas::MAX_PER_RECORD, 'Máximo de '.TagSchemas::MAX_PER_RECORD.' listas por conversa')]);
    }

    public static function block(): Schema
    {
        return Z::object(['blocked' => Z::boolean()]);
    }

    public static function push(): Schema
    {
        return Z::object([
            'endpoint' => Z::string()->min(1)->max(2000),
            'keys' => Z::object(['p256dh' => Z::string()->regex('/^[A-Za-z0-9_-]{80,100}$/D', 'Chave inválida.'), 'auth' => Z::string()->regex('/^[A-Za-z0-9_-]{16,40}$/D', 'Chave inválida.')]),
        ]);
    }

    public static function pushEndpoint(): Schema
    {
        return Z::object(['endpoint' => Z::string()->min(1)->max(2000)]);
    }

    public static function text(): Schema
    {
        return Z::object([
            'clientId' => self::clientId(),
            'body' => Z::string()->max(SendService::MAX_TEXT + 1000)->default(''),
            'replyToId' => self::id()->optional()->nullable(),
            // Pessoas marcadas num grupo: o texto traz `@nome`, e aqui vai de quem é cada nome (`all`, todos).
            'mentions' => Z::array(Z::object(['id' => Z::string()->regex('/^(all|\d{5,30}@(c\.us|lid))$/D', 'Pessoa inválida.'), 'name' => Z::string()->trim()->min(1)->max(200)]))->max(100)->optional(),
            // Resposta rápida com anexo: o arquivo sai do cadastro, com o texto da caixa como legenda (no áudio, em mensagem própria).
            'quickReplyId' => self::id()->optional()->nullable(),
        ]);
    }

    public static function forward(): Schema
    {
        // `again`: a que o WhatsApp recusou, de novo na mesma conversa.
        return Z::object(['clientId' => self::clientId(), 'messageId' => self::id('Escolha a mensagem'), 'again' => Z::boolean()->optional()]);
    }

    /** Um emoji, ou vazio para tirar a reação. */
    public static function reaction(): Schema
    {
        return Z::object(['emoji' => Z::string()->trim()->max(40, 'Escolha um emoji.')
            ->refine(static fn ($v) => preg_match('/^[^\p{L}\s<>]*$/Du', (string) $v) === 1 && ! ctype_digit((string) $v), 'Escolha um emoji.')]);
    }

    public static function file(): Schema
    {
        return Z::object([
            'clientId' => self::clientId(),
            'body' => Z::string()->max(5000)->optional()->nullable(),
            'replyToId' => Z::string()->max(60)->optional()->nullable(),
        ]);
    }

    /** Documento do Orvya, com o texto da caixa como legenda. */
    public static function document(): Schema
    {
        return Z::object([
            'clientId' => self::clientId(),
            'documentId' => self::id('Escolha o documento'),
            'body' => Z::string()->max(5000)->optional()->nullable(),
            'replyToId' => self::id()->optional()->nullable(),
        ]);
    }

    public static function sendTemplate(): Schema
    {
        return Z::object([
            'clientId' => self::clientId(),
            'templateId' => self::id('Escolha o modelo'),
            'values' => Z::record(Z::string(), Z::string()->max(1000))->default([]),
        ]);
    }

    public static function fill(): Schema
    {
        return Z::object(['body' => Z::string()->max(5000)->default('')]);
    }

    public static function template(): Schema
    {
        return Z::object([
            'title' => Z::string('Obrigatório')->trim()->min(3, 'Use pelo menos 3 letras.')->max(60, 'Máximo de 60 caracteres'),
            'category' => Z::enum(['UTILITY', 'MARKETING'], 'Escolha o tipo.'),
            'body' => Z::string('Obrigatório')->trim()->min(1, 'Obrigatório')->max(1024, 'Máximo de 1.024 caracteres'),
            'footer' => Z::string()->trim()->max(60, 'Máximo de 60 caracteres')->optional()->nullable(),
            'examples' => Z::record(Z::string(), Z::string()->max(200))->default([]),
        ]);
    }

    public static function qrPlatform(): Schema
    {
        return Z::object(['release' => Z::enum(WhatsAppPlatform::RELEASES), 'tenantIds' => Z::array(self::id())->max(200)->default([])]);
    }

    public static function platform(): Schema
    {
        return Z::object([
            'appId' => self::metaId(),
            'configId' => self::metaId(),
            'appSecret' => Z::string()->trim()->max(100)->optional()->nullable()
                ->refine(static fn ($v) => $v === null || $v === '' || preg_match('/^[a-f0-9]{32}$/D', $v), 'A chave secreta do aplicativo tem 32 caracteres, de 0 a 9 e de a a f.'),
            'transcriptionKey' => Z::string()->trim()->max(300)->optional()->nullable()
                ->refine(static fn ($v) => $v === null || $v === '' || str_starts_with($v, 'sk-'), 'A chave da transcrição começa com "sk-".'),
            'release' => Z::enum(WhatsAppPlatform::RELEASES),
            'tenantIds' => Z::array(self::id())->max(200)->default([]),
        ]);
    }
}
