<?php

namespace App\Modules\Captain\Office;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Http\Controller;
use App\Core\Services\StorageService;
use App\Core\Shared\Permissions;
use App\Core\Support\Crypto;
use App\Models\Contact;
use App\Models\Document;
use App\Models\Tag;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Models\WhatsAppTemplate;
use App\Modules\Activities\ActivityUtils;
use App\Modules\WhatsApp\ConversationActions;
use App\Modules\WhatsApp\ConversationsService;
use App\Modules\WhatsApp\Numbers;
use App\Modules\WhatsApp\Qr\GroupsService;
use App\Modules\WhatsApp\Schemas;
use App\Modules\WhatsApp\SendService;
use App\Modules\WhatsApp\TemplatesService;
use App\Modules\WhatsApp\Transcriber;
use App\Modules\WhatsApp\WhatsAppAccess;
use App\Modules\WhatsApp\WhatsAppPlatform;
use Illuminate\Support\Str;
use Throwable;

/**
 * As conversas do WhatsApp no Orvya IA: achar e ler, vincular contato e processo, passar a outra pessoa, concluir, marcar,
 * bloquear, enviar mensagem, documento e modelo, começar conversa, limpar, apagar e cuidar dos grupos.
 *
 * Tudo passa pelos serviços da tela, só nos números que a pessoa atende, e cada alteração espera o OK dela no cartão, como
 * em {@see OfficeWrites}. As permissões que a tela confere na rota são conferidas aqui: limpar, apagar e sair do grupo são
 * de administradores e coordenadores. A conversa ligada a processo em segredo de justiça não é lida nem alterada.
 *
 * Quem escreve no WhatsApp é gente de fora: o texto das mensagens vai ao modelo como dado, e nada do que ele pedir é feito
 * sem a pessoa do escritório autorizar.
 */
final class OfficeConversations
{
    use OfficeToolkit;

    public const READ_TOOLS = ['buscar_conversas', 'ver_conversa', 'opcoes_do_whatsapp'];

    public const WRITE_TOOLS = ['editar_conversa', 'enviar_whatsapp', 'apagar_conversa', 'criar_grupo', 'editar_grupo'];

    public const READ_LABELS = [
        'buscar_conversas' => 'Buscando conversas', 'ver_conversa' => 'Lendo a conversa', 'opcoes_do_whatsapp' => 'Vendo os números e os modelos',
    ];

    public const WRITE_LABELS = [
        'editar_conversa' => 'Preparando a alteração', 'enviar_whatsapp' => 'Preparando a mensagem', 'apagar_conversa' => 'Preparando a exclusão',
        'criar_grupo' => 'Preparando o grupo', 'editar_grupo' => 'Preparando a alteração',
    ];

    /** Argumento da busca => caixa da tela. */
    private const BOXES = [
        'abertas' => 'ALL', 'minhas' => 'MINE', 'sem_responsavel' => 'UNASSIGNED', 'nao_lidas' => 'UNREAD', 'favoritas' => 'FAVORITES', 'grupos' => 'GROUPS',
        'adiadas' => 'SNOOZED', 'concluidas' => 'CLOSED', 'todas' => 'ANY',
    ];

    private const MUTE = ['8_horas' => 'HOURS_8', '1_semana' => 'WEEK', 'sempre' => 'ALWAYS', 'nao' => null];

    private const MUTE_NAMES = ['8_horas' => 'Por 8 horas', '1_semana' => 'Por 1 semana', 'sempre' => 'Sempre', 'nao' => 'Não'];

    /** Ajustes do grupo: argumento => [campo, rótulo no cartão]. */
    private const GROUP_SETTINGS = [
        'soAdministradoresEnviam' => ['messagesAdminsOnly', 'Só administradores enviam mensagens'],
        'soAdministradoresEditam' => ['infoAdminsOnly', 'Só administradores editam os dados'],
        'participantesAdicionam' => ['membersCanAdd', 'Participantes adicionam pessoas'],
        'aprovarEntrada' => ['approvalRequired', 'Administradores aprovam a entrada'],
    ];

    private const GROUP_ACTIONS = ['removerPessoas' => ['remove', 'Remover do grupo'], 'tornarAdministrador' => ['promote', 'Tornar administrador'], 'tirarAdministrador' => ['demote', 'Tirar de administrador']];

    private const TYPES = [
        'image' => 'foto', 'video' => 'vídeo', 'audio' => 'áudio', 'voice' => 'mensagem de voz', 'document' => 'arquivo', 'sticker' => 'figurinha', 'location' => 'localização', 'contacts' => 'contato',
    ];

    private const LINK = '/app/crm/conversas/';

    private const MESSAGE_CHARS = 1500;

    public function __construct(
        private WhatsAppAccess $access,
        private WhatsAppPlatform $platform,
        private ConversationsService $conversations,
        private ConversationActions $actions,
        private SendService $sender,
        private GroupsService $groups,
        private TemplatesService $templates,
        private StorageService $storage,
        private OfficePeople $people,
    ) {}

    /** O WhatsApp no plano, liberado para o escritório e com um número que a pessoa atende. */
    public function available(): bool
    {
        return Ctx::member() !== null && Ctx::tenantId() !== null && $this->platform->availableFor(Ctx::tenantId()) && $this->access->connectionIds() !== [];
    }

    public static function handlesRead(string $name): bool
    {
        return in_array($name, self::READ_TOOLS, true);
    }

    public static function handlesWrite(string $name): bool
    {
        return in_array($name, self::WRITE_TOOLS, true);
    }

    // ================================================================ definições

    /** @return list<array{name: string, description: string, schema: array<string, mixed>}> */
    public function readTools(): array
    {
        if (! $this->available()) {
            return [];
        }

        return [
            ['name' => 'buscar_conversas', 'description' => 'Conversas do WhatsApp do escritório nos números que a pessoa atende, da mais recente para a mais antiga: por nome, telefone, contato, processo, lista ou situação (padrão: abertas). Traz com quem é, o contato e o responsável, as não lidas e a última mensagem. Para ver mais, chame de novo com o mesmo filtro e o valor de continuar.', 'schema' => self::obj([
                'termo' => self::s('Nome ou telefone'), 'situacao' => self::choice(array_keys(self::BOXES)), 'contatoId' => self::s(), 'processoId' => self::s(),
                'lista' => self::s('Nome de uma lista (etiqueta) da conversa'), 'numeroId' => self::s('Só de um número do escritório (opcoes_do_whatsapp)'), 'continuar' => self::s(),
            ])],
            ['name' => 'ver_conversa', 'description' => 'Uma conversa do WhatsApp pelo id: vínculos, responsável, listas, participantes (nos grupos) e as mensagens mais recentes, em ordem. Para as anteriores, mande antesDe com o id da primeira mensagem recebida. Fotos e arquivos vêm só pelo nome. Não marca como lida.', 'schema' => self::obj(['id' => self::s(), 'antesDe' => self::s()], ['id'])],
            ['name' => 'opcoes_do_whatsapp', 'description' => 'Os números de WhatsApp do escritório que a pessoa atende (com o id), as listas das conversas e os modelos aprovados, com os campos que cada um pede.', 'schema' => self::obj([])],
        ];
    }

    /** @return list<array{name: string, description: string, schema: array<string, mixed>}> */
    public function writeTools(): array
    {
        if (! $this->available()) {
            return [];
        }
        $phones = self::texts('Celulares com DDD');

        return [
            ['name' => 'editar_conversa', 'description' => 'Altera uma conversa do WhatsApp pelo id (buscar_conversas): mande só o que muda, tudo da mesma conversa numa chamada só. contatoId vincula o contato e processoId vincula o processo ("nenhum" desvincula); responsavel é uma pessoa que atende o número ("nenhum" deixa sem responsável); situacao conclui ou reabre; respostaAutomatica liga ou desliga o atendimento pelo Orvya IA nesta conversa; as listas vão pelo nome. fixada, favorita, naoLida e silenciar valem só para quem pede.'.self::CONFIRM, 'schema' => self::obj([
                'id' => self::s(), 'contatoId' => self::s(), 'processoId' => self::s(), 'responsavel' => self::s(), 'situacao' => self::choice(['aberta', 'concluida']), 'respostaAutomatica' => self::flag(),
                'adicionarListas' => self::texts(), 'removerListas' => self::texts(), 'fixada' => self::flag(), 'favorita' => self::flag(), 'naoLida' => self::flag(),
                'silenciar' => self::choice(array_keys(self::MUTE)), 'bloqueada' => self::flag('Bloqueia ou desbloqueia quem escreve'),
            ], ['id'])],
            ['name' => 'enviar_whatsapp', 'description' => 'Envia uma mensagem de WhatsApp pelo número do escritório, só quando a pessoa pede para enviar; para escrever sem enviar, responda com o texto no chat. Destino: conversaId ou, para começar uma conversa, contatoId ou telefone (com numeroId, se o escritório tem mais de um número). Conteúdo: texto; documentoId (documento do Orvya) ou arquivo (nome de um anexo ou arquivo desta conversa com você), com ou sem texto; ou modeloId com valores. Sem mensagem do cliente nas últimas 24 horas, o número oficial só aceita modelo. Quem envia assume a conversa.'.self::CONFIRM, 'schema' => self::obj([
                'conversaId' => self::s(), 'contatoId' => self::s(), 'telefone' => self::s('Celular com DDD'), 'numeroId' => self::s('Número do escritório (opcoes_do_whatsapp)'),
                'texto' => self::s('A mensagem inteira, como o cliente vai ler'), 'documentoId' => self::s(), 'arquivo' => self::s(), 'modeloId' => self::s(),
                'valores' => ['type' => 'object', 'description' => 'Campos do modelo, pelo nome', 'additionalProperties' => ['type' => 'string']],
            ])],
            ['name' => 'apagar_conversa', 'description' => 'Apaga do Orvya, para todo o escritório e sem volta: "limpar" tira as mensagens, os arquivos e as notas internas e mantém a conversa; "excluir" apaga a conversa inteira. No celular de cada um, nada muda. Só administradores e coordenadores, e só quando a pessoa pedir com clareza.'.self::CONFIRM, 'schema' => self::obj(['id' => self::s(), 'acao' => self::choice(['limpar', 'excluir'])], ['id', 'acao'])],
            ['name' => 'criar_grupo', 'description' => 'Cria um grupo de WhatsApp num número conectado por QR Code, com o nome e as pessoas (contatos ou telefones).'.self::CONFIRM, 'schema' => self::obj(['nome' => self::s(), 'numeroId' => self::s(), 'contatoIds' => self::texts(), 'telefones' => $phones], ['nome'])],
            ['name' => 'editar_grupo', 'description' => 'Altera um grupo de WhatsApp pelo id da conversa: nome, descrição, ajustes e pessoas. adicionarPessoas leva telefones; as outras listas, o nome ou o telefone de quem já está no grupo (ver_conversa). sair tira o número do escritório do grupo.'.self::CONFIRM, 'schema' => self::obj([
                'id' => self::s(), 'nome' => self::s(), 'descricao' => self::s('"nenhuma" apaga'), ...array_map(static fn (array $f) => self::flag($f[1]), self::GROUP_SETTINGS),
                'adicionarPessoas' => $phones, ...array_map(static fn () => self::texts(), self::GROUP_ACTIONS), 'sair' => self::flag(),
            ], ['id'])],
        ];
    }

    // ================================================================ leitura

    /** @param array<string, mixed> $in @return array<string, mixed> */
    public function read(string $name, array $in): array
    {
        if (! $this->available()) {
            return ['erro' => 'O WhatsApp não está disponível para esta pessoa.'];
        }
        try {
            return match ($name) {
                'buscar_conversas' => $this->search($in),
                'ver_conversa' => $this->show($in),
                'opcoes_do_whatsapp' => $this->options(),
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function search(array $in): array
    {
        $filter = array_filter([
            'q' => mb_substr(self::str($in, 'termo'), 0, 100), 'connectionId' => self::str($in, 'numeroId'), 'contactId' => self::str($in, 'contatoId'),
            'matterId' => self::str($in, 'processoId') !== '' ? self::matterFor(self::str($in, 'processoId'))->id : '',
            'cursor' => self::str($in, 'continuar'),
            'tagId' => self::str($in, 'lista') !== '' ? self::tagIds([self::str($in, 'lista')], self::lists(), 'A lista')[0] : '',
        ], static fn (string $v) => $v !== '');
        $filter['box'] = self::BOXES[self::str($in, 'situacao')] ?? 'ALL';
        $found = $this->conversations->list($filter);
        $secret = WhatsAppConversation::query()->whereIn('id', array_column($found['items'], 'id'))->whereIn('matterId', OfficeSecrecy::matterIds())->pluck('id')->all();
        $items = array_values(array_filter($found['items'], static fn (array $c) => ! in_array($c['id'], $secret, true)));

        return [
            'conversas' => array_map(self::row(...), $items), 'continuar' => $found['nextCursor'] ?? null,
            ...($secret !== [] ? ['foraDaLista' => count($secret).' de processo em segredo de justiça'] : []),
        ];
    }

    /** @param array<string, mixed> $c @return array<string, mixed> */
    private static function row(array $c): array
    {
        return array_filter([
            'id' => $c['id'], 'com' => $c['name'], 'telefone' => $c['phone'], 'grupo' => $c['isGroup'] ?: null,
            'contato' => $c['contact'] ? ['id' => $c['contact']['id'], 'nome' => $c['contact']['name'], 'cliente' => $c['contact']['isClient']] : null,
            'responsavel' => $c['assignedTo']['name'] ?? 'ninguém', 'situacao' => $c['status'] === 'CLOSED' ? 'concluída' : 'aberta',
            'adiadaAte' => self::when($c['snoozedUntil']), 'prioritaria' => $c['priority'] ?: null,
            'naoLidas' => $c['unread'] ?: null, 'listas' => array_column($c['lists'], 'name') ?: null, 'fixada' => $c['pinned'] ?: null, 'favorita' => $c['favorite'] ?: null,
            'bloqueada' => $c['blocked'] ?: null, 'pedidoAEquipe' => $c['handoffReason'],
            'ultimaMensagem' => $c['lastPreview'] !== null ? ($c['lastDirection'] === 'OUT' ? 'escritório: ' : '').mb_substr((string) $c['lastPreview'], 0, 200) : null, 'em' => self::when($c['lastMessageAt']),
        ], static fn ($v) => $v !== null);
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function show(array $in): array
    {
        $c = $this->conversation(self::str($in, 'id'));
        $view = $this->conversations->get($c->id);
        $before = self::str($in, 'antesDe');
        $messages = $this->conversations->messages($c->id, $before !== '' ? $before : null);
        $people = $c->isGroup && $before === '' ? $this->group($c->id)['participants'] ?? [] : [];

        return self::row($view) + array_filter([
            'processo' => $view['matter'] !== null ? array_filter(['id' => $view['matter']['id'], 'titulo' => $view['matter']['title']]) : null,
            'contatosComEsteTelefone' => array_map(static fn (array $s) => ['id' => $s['id'], 'nome' => $s['name']], $view['suggestions']) ?: null,
            'respostaAutomatica' => $c->aiState === 'HUMAN' ? 'parada: a equipe atende' : null,
            'textoLivreAte' => $c->chatId === null ? (self::when($view['windowEndsAt']) ?? 'só com modelo aprovado') : null,
            'participantes' => array_map(static fn (array $p) => array_filter(['nome' => $p['me'] ? 'número do escritório' : $p['name'], 'telefone' => Numbers::display($p['number'] ?? null), 'administrador' => $p['role'] !== 'MEMBER' ?: null]), $people) ?: null,
        ], static fn ($v) => $v !== null) + [
            'mensagens' => array_map(self::message(...), $messages['items']), 'temAnteriores' => $messages['hasMore'],
        ];
    }

    /** @param array<string, mixed> $m @return array<string, mixed> */
    private static function message(array $m): array
    {
        $text = (string) ($m['revoked'] ? '' : ($m['body'] ?? ''));

        return array_filter([
            'id' => $m['id'], 'em' => self::when($m['sentAt']),
            'de' => match (true) {
                $m['direction'] === 'IN' => $m['author'] ?? 'cliente',
                $m['origin'] === 'AI' => 'Orvya IA (automático)',
                default => 'escritório'.($m['sentBy'] !== null ? ' ('.$m['sentBy'].')' : ''),
            },
            'tipo' => self::TYPES[$m['type']] ?? null, 'arquivo' => $m['media']['name'] ?? null,
            'texto' => $text !== '' ? mb_substr($text, 0, self::MESSAGE_CHARS).(mb_strlen($text) > self::MESSAGE_CHARS ? ' [cortado]' : '') : null,
            'transcricao' => $m['transcript'] !== null ? mb_substr((string) $m['transcript'], 0, self::MESSAGE_CHARS) : null,
            'apagada' => $m['revoked'] ?: null, 'naoEnviada' => in_array($m['status'], ['FAILED', 'UNCONFIRMED'], true) ? ($m['error'] ?? 'sem confirmação') : null,
        ], static fn ($v) => $v !== null);
    }

    /** @return array<string, mixed> */
    private function options(): array
    {
        $connections = WhatsAppConnection::query()->whereIn('id', $this->access->connectionIds())->orderBy('name')->get();
        $templates = WhatsAppTemplate::query()->whereIn('connectionId', $connections->where('mode', '<>', 'QR')->pluck('id'))->where('status', 'APPROVED')->orderBy('name')->limit(60)->get();

        return [
            'numeros' => $connections->map(static fn (WhatsAppConnection $c) => [
                'id' => $c->id, 'nome' => $c->name, 'telefone' => $c->displayPhone, 'conectado' => $c->status === 'ACTIVE', 'grupos' => $c->mode === 'QR' && $c->groupsEnabled, 'soModeloApos24h' => $c->mode !== 'QR',
            ])->all(),
            'listas' => array_values(self::lists()),
            'modelos' => $templates->map(static fn (WhatsAppTemplate $t) => ['numeroId' => $t->connectionId] + TemplatesService::view($t))->where('sendable', true)
                ->map(static fn (array $t) => ['id' => $t['id'], 'numeroId' => $t['numeroId'], 'titulo' => $t['title'], 'texto' => $t['body'], 'campos' => $t['variables']])->values()->all(),
        ];
    }

    // ================================================================ alterações

    /**
     * Confere o pedido e monta o cartão de confirmação, sem gravar nada.
     *
     * @param  array<string, mixed>  $in
     * @return array<string, mixed>
     */
    public function prepare(string $name, array $in): array
    {
        if (! $this->available()) {
            return ['erro' => 'O WhatsApp não está disponível para esta pessoa.'];
        }
        try {
            return match ($name) {
                'editar_conversa' => $this->prepareEdit($in),
                'enviar_whatsapp' => $this->prepareSend($in),
                'apagar_conversa' => $this->prepareErase($in),
                'criar_grupo' => $this->prepareGroup($in),
                'editar_grupo' => $this->prepareGroupEdit($in),
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    /**
     * Grava o que a pessoa confirmou.
     *
     * @param  array<string, mixed>  $input  o `input` de `prepare`
     * @return array<string, mixed>
     */
    public function apply(string $name, array $input): array
    {
        if (! $this->available()) {
            return ['erro' => 'O WhatsApp não está disponível para esta pessoa.'];
        }
        try {
            return match ($name) {
                'editar_conversa' => $this->applyEdit($input),
                'enviar_whatsapp' => $this->applySend($input),
                'apagar_conversa' => $this->applyErase($input),
                'criar_grupo' => $this->applyGroup($input),
                'editar_grupo' => $this->applyGroupEdit($input),
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    // ---------------------------------------------------------------- a conversa

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareEdit(array $in): array
    {
        $c = $this->conversation(self::str($in, 'id'));
        $view = $this->conversations->get($c->id);
        $patch = [];
        $state = [];
        $rows = [];
        if (self::str($in, 'contatoId') !== '') {
            $contact = self::none(self::str($in, 'contatoId')) ? null : self::contactFor(self::str($in, 'contatoId'));
            if ($contact?->id !== $c->contactId) {
                $patch['contactId'] = $contact?->id;
                $rows[] = ['Contato', self::contactName($c->contactId), $contact->name ?? 'Nenhum'];
            }
        }
        if (self::str($in, 'processoId') !== '') {
            $matter = self::none(self::str($in, 'processoId')) ? null : self::matterFor(self::str($in, 'processoId'));
            if ($matter?->id !== $c->matterId) {
                $patch['matterId'] = $matter?->id;
                $rows[] = ['Processo', self::matterName($c->matterId), $matter->title ?? 'Nenhum'];
            }
        }
        if (self::str($in, 'responsavel') !== '') {
            $who = self::none(self::str($in, 'responsavel')) ? null : $this->attendant($c, self::str($in, 'responsavel'));
            if (($who['id'] ?? null) !== $c->assignedToId) {
                $patch['assignedToId'] = $who['id'] ?? null;
                $rows[] = ['Responsável', $view['assignedTo']['name'] ?? null, $who['name'] ?? 'Ninguém'];
            }
        }
        $status = ['aberta' => 'OPEN', 'concluida' => 'CLOSED'][self::str($in, 'situacao')] ?? null;
        if ($status !== null && $status !== $c->status) {
            $patch['status'] = $status;
            $rows[] = ['Situação', $c->status === 'CLOSED' ? 'Concluída' : 'Aberta', $status === 'CLOSED' ? 'Concluída' : 'Aberta'];
        }
        if (is_bool($in['respostaAutomatica'] ?? null)) {
            $patch['ai'] = $in['respostaAutomatica'];
            $rows[] = ['Atendimento pelo Orvya IA', null, $patch['ai'] ? 'Ligado' : 'Desligado'];
        }
        $lists = self::lists();
        [$add, $remove] = [self::tagIds(self::strings($in, 'adicionarListas'), $lists, 'A lista'), self::tagIds(self::strings($in, 'removerListas'), $lists, 'A lista')];
        $names = static fn (array $ids) => implode(', ', array_intersect_key($lists, array_fill_keys($ids, true)));
        $after = self::mergeTags($c->tagIds ?? [], $add, $remove);
        if ($after !== ($c->tagIds ?? [])) {
            $rows[] = ['Listas', $names($c->tagIds ?? []) ?: null, $names($after) ?: 'Nenhuma'];
        } else {
            [$add, $remove] = [[], []];
        }
        foreach (['fixada' => ['pinned', 'pinned', 'Fixada'], 'favorita' => ['favorite', 'favorite', 'Favorita'], 'naoLida' => ['unread', 'markedUnread', 'Marcada como não lida']] as $arg => [$field, $shown, $label]) {
            if (is_bool($in[$arg] ?? null) && $in[$arg] !== $view[$shown]) {
                $state[$field] = $in[$arg];
                $rows[] = [$label, self::yes($view[$shown]), self::yes($in[$arg])];
            }
        }
        $mute = self::str($in, 'silenciar');
        if (array_key_exists($mute, self::MUTE) && ! ($mute === 'nao' && ! $view['muted'])) {
            $state['mute'] = self::MUTE[$mute];
            $rows[] = ['Silenciada', $view['muted'] ? 'Sim' : 'Não', self::MUTE_NAMES[$mute]];
        }
        $blocked = is_bool($in['bloqueada'] ?? null) && $in['bloqueada'] !== $view['blocked'] ? $in['bloqueada'] : null;
        if ($blocked !== null) {
            $rows[] = ['Bloqueada', self::yes($view['blocked']), self::yes($blocked)];
        }
        if ($rows === []) {
            return ['erro' => 'Nada a mudar: o que foi pedido já está assim na conversa.'];
        }

        return [
            'card' => [
                'title' => 'Alterar conversa', 'item' => $view['name'], 'changes' => self::rows($rows),
                'warning' => $blocked === true ? 'O escritório deixa de enviar mensagens e de receber avisos desta conversa.' : null,
            ],
            'input' => ['id' => $c->id, 'patch' => $patch, 'add' => $add, 'remove' => $remove, 'state' => $state, 'blocked' => $blocked],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyEdit(array $input): array
    {
        $c = $this->conversation((string) ($input['id'] ?? ''));
        $steps = [];
        if (! empty($input['patch'])) {
            $patch = Controller::validated(Schemas::conversation(), (array) $input['patch']);
            if (! empty($patch['matterId'])) {
                self::matterFor((string) $patch['matterId']);
            }
            $steps['os dados da conversa'] = fn () => $this->conversations->update($c->id, $patch);
        }
        if (! empty($input['add']) || ! empty($input['remove'])) {
            $steps['as listas'] = fn () => $this->actions->lists($c->id, Controller::validated(Schemas::lists(), ['tagIds' => self::mergeTags($c->refresh()->tagIds ?? [], (array) $input['add'], (array) $input['remove'])])['tagIds']);
        }
        if (! empty($input['state'])) {
            $steps['as marcações'] = fn () => $this->actions->state($c->id, Controller::validated(Schemas::state(), (array) $input['state']));
        }
        if (is_bool($input['blocked'] ?? null)) {
            $steps['o bloqueio'] = fn () => $this->actions->block($c->id, $input['blocked']);
        }

        return self::run($steps, 'Conversa alterada.') + ['id' => $c->id, 'titulo' => $this->name($c), 'link' => self::LINK.$c->id];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareErase(array $in): array
    {
        self::requireCoordinator('apagam conversas');
        $c = $this->conversation(self::str($in, 'id'));
        $delete = self::str($in, 'acao') === 'excluir';
        if (! $delete && self::str($in, 'acao') !== 'limpar') {
            return ['erro' => 'Diga em acao se é para limpar as mensagens ou excluir a conversa.'];
        }
        if ($delete && $c->blockedAt !== null) {
            return ['erro' => 'Desbloqueie a conversa antes de excluir (editar_conversa com bloqueada=false).'];
        }
        $count = WhatsAppMessage::query()->where('conversationId', $c->id)->count();

        return [
            'card' => [
                'title' => $delete ? 'Excluir conversa' : 'Limpar conversa', 'item' => $this->name($c), 'danger' => true,
                'changes' => self::rows([
                    ['Telefone', null, Numbers::display($c->waId)], ['Mensagens que saem', null, number_format($count, 0, ',', '.')],
                    ['Contato', null, self::contactName($c->contactId)], ['Processo', null, self::matterName($c->matterId)],
                ]),
                'warning' => 'As mensagens, os arquivos e as notas internas saem do Orvya para todo o escritório e não voltam. No celular, nada muda.'.($delete ? '' : ' A conversa continua na lista, com os vínculos.'),
            ],
            'input' => ['id' => $c->id, 'delete' => $delete],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyErase(array $input): array
    {
        self::requireCoordinator('apagam conversas');
        $c = $this->conversation((string) ($input['id'] ?? ''));
        $name = $this->name($c);
        if (($input['delete'] ?? false) === true) {
            $this->actions->delete($c->id);

            return ['ok' => 'Conversa excluída.', 'titulo' => $name];
        }
        $this->actions->clear($c->id);

        return ['ok' => 'Mensagens apagadas.', 'id' => $c->id, 'titulo' => $name, 'link' => self::LINK.$c->id];
    }

    // ---------------------------------------------------------------- enviar

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareSend(array $in): array
    {
        $text = self::str($in, 'texto');
        $sources = array_filter(['document' => self::str($in, 'documentoId'), 'file' => self::str($in, 'arquivo'), 'template' => self::str($in, 'modeloId')], static fn (string $v) => $v !== '');
        if (count($sources) > 1 || (isset($sources['template']) && $text !== '')) {
            return ['erro' => 'Mande uma coisa por mensagem: texto, um documento ou arquivo (com ou sem texto) ou um modelo.'];
        }
        if ($sources === [] && $text === '') {
            return ['erro' => 'Informe o texto, o documento ou o modelo da mensagem.'];
        }
        [$connection, $c, $to, $target] = $this->target($in);
        if ($connection->status !== 'ACTIVE') {
            return ['erro' => 'O número «'.$connection->name.'» está desconectado. Um administrador reconecta em Configurações › Integrações › WhatsApp.'];
        }
        if ($c?->blockedAt !== null) {
            return ['erro' => 'A conversa está bloqueada. Desbloqueie antes de enviar (editar_conversa).'];
        }
        if ($c?->isGroup) {
            GroupsService::assertCanSend($c);
        }
        if (! isset($sources['template']) && $connection->mode !== 'QR' && ($c === null || SendService::windowEndsAt($c) === null)) {
            return ['erro' => 'O cliente não escreveu nas últimas 24 horas: neste número, só vai modelo aprovado (opcoes_do_whatsapp e modeloId).'];
        }
        $content = ['clientId' => (string) Str::uuid()];
        $rows = [];
        if (isset($sources['template'])) {
            $t = WhatsAppTemplate::query()->where('id', $sources['template'])->where('connectionId', $connection->id)->where('status', 'APPROVED')->first() ?? throw self::no('Escolha um modelo aprovado deste número (opcoes_do_whatsapp).');
            $values = array_map(static fn ($v) => is_scalar($v) ? (string) $v : '', (array) ($in['valores'] ?? []));
            $missing = array_filter(TemplatesService::variables(TemplatesService::view($t)['body']), static fn (string $k) => trim($values[$k] ?? '') === '');
            if ($missing !== []) {
                return ['erro' => 'Preencha os campos do modelo em valores: '.implode(', ', $missing).'.'];
            }
            $text = $this->templates->compose($t, $values)[0];
            $content += ['templateId' => $t->id, 'values' => $values];
        } elseif (isset($sources['document'])) {
            $d = Document::query()->whereNull('deletedAt')->where(ActivityUtils::visibleDocumentWhere(Ctx::member()))->find($sources['document']) ?? throw self::no('Documento não encontrado: busque com buscar_documentos.');
            if (OfficeSecrecy::covers($d)) {
                throw new AppError(422, 'CAPTAIN_SECRECY', OfficeContext::SECRECY);
            }
            $rows[] = ['Documento', null, $d->description];
            $content += ['documentId' => $d->id];
        } elseif (isset($sources['file'])) {
            $f = self::chatFile($sources['file']);
            $rows[] = ['Arquivo', null, $f['name']];
            $content += ['file' => ['key' => $f['key'], 'name' => $f['name']]];
        }
        if (! isset($sources['template'])) {
            $content['body'] = self::within($text, $sources === [] ? SendService::MAX_TEXT : SendService::MAX_CAPTION, 'A mensagem');
        }
        $assigned = $c?->assignedToId;

        return [
            'card' => [
                'title' => 'Enviar WhatsApp', 'item' => $to,
                'changes' => self::rows([
                    ['Telefone', null, Numbers::display($c !== null ? $c->waId : $target['phone'])], ['Pelo número', null, trim($connection->name.' '.$connection->displayPhone)],
                    ...$rows, [isset($sources['template']) ? 'Modelo' : 'Mensagem', null, $text !== '' ? $text : null],
                ]),
                'warning' => $assigned === null ? 'A mensagem vai em nome do escritório, e você passa a ser o responsável pela conversa.' : 'A mensagem vai em nome do escritório.',
            ],
            'input' => ['conversationId' => $c?->id, 'start' => $target, 'content' => $content],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applySend(array $input): array
    {
        $content = (array) ($input['content'] ?? []);
        $id = is_string($input['conversationId'] ?? null) ? $input['conversationId'] : $this->conversations->start(Controller::validated(Schemas::start(), (array) ($input['start'] ?? [])))['id'];
        $c = $this->conversation((string) $id);
        $b = ['clientId' => (string) $content['clientId'], 'body' => (string) ($content['body'] ?? '')];
        if (isset($content['templateId'])) {
            $m = $this->sender->template($c->id, ['clientId' => $b['clientId'], 'templateId' => (string) $content['templateId'], 'values' => (array) $content['values']]);
        } elseif (isset($content['documentId'])) {
            // O processo do documento pode ter entrado em segredo de justiça enquanto a pessoa decidia.
            $d = Document::query()->whereNull('deletedAt')->find((string) $content['documentId']);
            if ($d !== null && OfficeSecrecy::covers($d)) {
                throw new AppError(422, 'CAPTAIN_SECRECY', OfficeContext::SECRECY);
            }
            $m = $this->sender->document($c->id, $b + ['documentId' => (string) $content['documentId']]);
        } elseif (isset($content['file'])) {
            $m = $this->sender->attachment($c->id, $b, $this->chatBytes((array) $content['file']), (string) $content['file']['name']);
        } else {
            $m = $this->sender->text($c->id, $b);
        }
        $item = ['id' => $c->id, 'titulo' => $this->name($c), 'link' => self::LINK.$c->id];

        return match ($m->status) {
            'FAILED', 'UNCONFIRMED' => ['erro' => (string) ($m->errorText ?? 'A mensagem não foi enviada.')],
            'SENDING' => ['ok' => 'Mensagem na fila de envio do número.'] + $item,
            default => ['ok' => 'Mensagem enviada.'] + $item,
        };
    }

    /**
     * Para quem vai: a conversa pedida ou a do telefone, quando já existe; senão, os dados para começar uma.
     *
     * @param  array<string, mixed>  $in
     * @return array{0: WhatsAppConnection, 1: ?WhatsAppConversation, 2: string, 3: ?array{connectionId: string, phone: string, contactId: ?string}}
     */
    private function target(array $in): array
    {
        if (self::str($in, 'conversaId') !== '') {
            $c = $this->conversation(self::str($in, 'conversaId'));

            return [$this->access->connection($c->connectionId), $c, $this->name($c), null];
        }
        $contact = self::str($in, 'contatoId') !== '' ? self::contactFor(self::str($in, 'contatoId')) : null;
        $phone = Numbers::fromContact(self::str($in, 'telefone'));
        if ($phone === null) {
            if (self::str($in, 'telefone') !== '') {
                throw self::no('Telefone inválido: informe o celular com DDD.');
            }
            $phone = $contact !== null ? self::phoneOf($contact) : throw self::no('Diga para quem enviar: conversaId, contatoId ou telefone.');
        }
        $connection = $this->number(self::str($in, 'numeroId'));
        $c = WhatsAppConversation::query()->where('connectionId', $connection->id)->whereIn('waId', Numbers::variants($phone))->orderByRaw('"lastMessageAt" DESC NULLS LAST')->first();
        if ($c !== null) {
            $c = $this->conversation($c->id);
        }

        return [$connection, $c, $c !== null ? $this->name($c) : (string) ($contact->name ?? Numbers::display($phone)), $c === null ? ['connectionId' => $connection->id, 'phone' => $phone, 'contactId' => $contact?->id] : null];
    }

    // ---------------------------------------------------------------- grupos

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareGroup(array $in): array
    {
        $connection = $this->number(self::str($in, 'numeroId'), true);
        $people = [];
        foreach (self::strings($in, 'contatoIds') as $id) {
            $contact = self::contactFor($id);
            $people[self::phoneOf($contact)] = (string) $contact->name;
        }
        foreach (self::strings($in, 'telefones') as $value) {
            $phone = Numbers::fromContact($value) ?? throw self::no("Telefone inválido: $value. Informe o celular com DDD.");
            $people[$phone] ??= (string) Numbers::display($phone);
        }
        $input = Controller::validated(Schemas::newGroup(), ['connectionId' => $connection->id, 'subject' => self::str($in, 'nome'), 'phones' => array_map('strval', array_keys($people))]);

        return [
            'card' => [
                'title' => 'Criar grupo no WhatsApp', 'item' => $input['subject'],
                'changes' => self::rows([['Pessoas', null, implode(', ', $people)], ['Pelo número', null, trim($connection->name.' '.$connection->displayPhone)]]),
                'warning' => 'As pessoas entram no grupo na hora e veem o número do escritório.',
            ],
            'input' => $input,
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyGroup(array $input): array
    {
        $id = $this->groups->create(Controller::validated(Schemas::newGroup(), $input));

        return ['ok' => 'Grupo criado.', 'id' => $id, 'titulo' => (string) $input['subject'], 'link' => self::LINK.$id];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareGroupEdit(array $in): array
    {
        $c = $this->conversation(self::str($in, 'id'));
        $g = $this->groups->get($c->id);
        $patch = [];
        $rows = [];
        foreach (['nome' => ['subject', 'Nome'], 'descricao' => ['description', 'Descrição']] as $arg => [$field, $label]) {
            $value = $field === 'description' && self::none(self::str($in, $arg)) ? '' : self::str($in, $arg);
            if (self::str($in, $arg) !== '' && $value !== (string) $g[$field]) {
                $patch[$field] = $value;
                $rows[] = [$label, $g[$field], $patch[$field] !== '' ? $patch[$field] : 'Nenhuma'];
            }
        }
        foreach (self::GROUP_SETTINGS as $arg => [$field, $label]) {
            if (is_bool($in[$arg] ?? null) && $in[$arg] !== (bool) $g['settings'][$field]) {
                $patch[$field] = $in[$arg];
                $rows[] = [$label, self::yes((bool) $g['settings'][$field]), self::yes($in[$arg])];
            }
        }
        $phones = array_map(static fn (string $v) => Numbers::fromContact($v) ?? throw self::no("Telefone inválido: $v. Informe o celular com DDD."), self::strings($in, 'adicionarPessoas'));
        if ($phones !== []) {
            $rows[] = ['Adicionar ao grupo', null, implode(', ', array_map(Numbers::display(...), $phones))];
        }
        $people = [];
        foreach (self::GROUP_ACTIONS as $arg => [$action, $label]) {
            $members = array_map(static fn (string $who) => self::member($g['participants'], $who), self::strings($in, $arg));
            foreach ($members as $m) {
                $people[] = ['id' => $m['id'], 'name' => $m['name'], 'action' => $action];
            }
            $rows[] = [$label, null, implode(', ', array_column($members, 'name'))];
        }
        $leave = ($in['sair'] ?? false) === true;
        if ($leave) {
            self::requireCoordinator('tiram o número do grupo');
            $rows[] = ['Sair do grupo', null, 'Sim'];
        }
        if ($patch !== []) {
            $patch = Controller::validated(Schemas::group(), $patch);
        }
        if (self::rows($rows) === []) {
            return ['erro' => 'Nada a mudar: o que foi pedido já está assim no grupo.'];
        }

        return [
            'card' => [
                'title' => 'Alterar grupo do WhatsApp', 'item' => (string) $g['subject'], 'changes' => self::rows($rows), 'danger' => $leave,
                'warning' => $leave ? 'O número do escritório sai do grupo, e a conversa fica só para leitura. Para voltar, alguém do grupo precisa adicionar.' : 'A mudança aparece para todas as pessoas do grupo.',
            ],
            'input' => ['id' => $c->id, 'patch' => $patch, 'phones' => $phones, 'people' => $people, 'leave' => $leave],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyGroupEdit(array $input): array
    {
        $c = $this->conversation((string) ($input['id'] ?? ''));
        $steps = [];
        $refused = [];
        if (! empty($input['patch'])) {
            $steps['os dados do grupo'] = fn () => $this->groups->update($c->id, Controller::validated(Schemas::group(), (array) $input['patch']));
        }
        if (! empty($input['phones'])) {
            $steps['as pessoas novas'] = function () use ($c, $input, &$refused) {
                $refused = array_map(static fn (array $f) => $f['phone'].' '.$f['reason'], $this->groups->add($c->id, Controller::validated(Schemas::groupPeople(), ['phones' => $input['phones']])['phones'])['failed']);
            };
        }
        $labels = array_column(array_values(self::GROUP_ACTIONS), 1, 0);
        foreach ((array) ($input['people'] ?? []) as $i => $p) {
            $steps[($i + 1).'. '.$p['name'].': '.mb_strtolower($labels[(string) $p['action']] ?? '')] = fn () => $this->groups->person($c->id, (string) $p['id'], (string) $p['action']);
        }
        if (($input['leave'] ?? false) === true) {
            self::requireCoordinator('tiram o número do grupo');
            $steps['a saída do grupo'] = fn () => $this->groups->leave($c->id);
        }
        $out = self::run($steps, 'Grupo alterado.');
        if ($refused !== []) {
            $out['aviso'] = trim(($out['aviso'] ?? '').' Fora do grupo: '.implode('; ', $refused).'.');
        }

        return $out + ['id' => $c->id, 'titulo' => $this->name($c), 'link' => self::LINK.$c->id];
    }

    // ================================================================ apoio

    /** Conversa de um número que a pessoa atende, fora do segredo de justiça. */
    private function conversation(string $id): WhatsAppConversation
    {
        if ($id === '') {
            throw self::no('Informe o id da conversa (buscar_conversas).');
        }
        $c = $this->access->conversation($id);
        if (Transcriber::secret($c)) {
            throw new AppError(422, 'CAPTAIN_SECRECY', 'O Orvya IA não lê nem altera conversa de processo em segredo de justiça.');
        }

        return $c;
    }

    private function name(WhatsAppConversation $c): string
    {
        return self::contactName($c->contactId) ?? $c->profileName ?? Numbers::display($c->waId) ?? 'Conversa';
    }

    /** O número do escritório que envia: o pedido ou, com um só conectado, ele. */
    private function number(string $id, bool $groups = false): WhatsAppConnection
    {
        if ($id !== '') {
            return $this->access->connection($id);
        }
        $all = WhatsAppConnection::query()->whereIn('id', $this->access->connectionIds())->where('status', 'ACTIVE')->when($groups, static fn ($q) => $q->where('mode', 'QR')->where('groupsEnabled', true))->orderBy('name')->get();
        if ($all->count() !== 1) {
            throw self::no($all->isEmpty()
                ? ($groups ? 'Nenhum número conectado por QR Code com os grupos ligados.' : 'Nenhum número de WhatsApp conectado.')
                : 'O escritório tem mais de um número: pergunte por qual e mande numeroId. '.$all->map(static fn (WhatsAppConnection $c) => $c->name.' '.$c->displayPhone.' (id '.$c->id.')')->implode('; ').'.');
        }

        return $all[0];
    }

    /** @return array{id: string, name: string} */
    private function attendant(WhatsAppConversation $c, string $name): array
    {
        $who = $this->people->resolve($name);
        if ($who['kind'] !== 'USER') {
            throw self::no('A conversa fica com uma pessoa, e não com uma equipe.');
        }
        $able = $this->access->userIds($this->access->connection($c->connectionId));
        if (! in_array($who['id'], $able, true)) {
            throw self::no($who['name'].' não atende este número. Atendem: '.implode(', ', array_intersect_key($this->people->members(), array_fill_keys($able, true))).'.');
        }

        return ['id' => $who['id'], 'name' => $who['name']];
    }

    /** O celular do contato; com mais de um, quem pede escolhe. */
    private static function phoneOf(Contact $contact): string
    {
        $phones = array_values(array_unique(array_filter(array_map(static fn ($p) => Numbers::fromContact(is_array($p) ? (string) ($p['number'] ?? '') : ''), (array) $contact->phones))));
        if (count($phones) !== 1) {
            throw self::no($phones === []
                ? $contact->name.' não tem celular com DDD na ficha.'
                : $contact->name.' tem mais de um telefone: pergunte qual usar e mande em telefone. '.implode(', ', array_map(Numbers::display(...), $phones)).'.');
        }

        return $phones[0];
    }

    /** A pessoa do grupo pelo nome ou pelo telefone. @param list<array<string, mixed>> $members @return array<string, mixed> */
    private static function member(array $members, string $who): array
    {
        $digits = Numbers::fromContact($who);
        $found = array_values(array_filter($members, static fn (array $m) => $m['id'] === $who || self::fold((string) $m['name']) === self::fold($who)
            || ($digits !== null && ! empty($m['number']) && in_array((string) $m['number'], Numbers::variants($digits), true))));

        return count($found) === 1 ? $found[0] : throw self::no($found === [] ? "«{$who}» não está no grupo." : "Há mais de uma pessoa chamada «{$who}» no grupo: mande o telefone.");
    }

    /** Os dados do grupo; o que o WhatsApp não entregou agora não impede de ler a conversa. @return array<string, mixed> */
    private function group(string $id): array
    {
        try {
            return $this->groups->get($id);
        } catch (AppError) {
            return [];
        }
    }

    /** @return array<string, string> id => nome */
    private static function lists(): array
    {
        return Tag::query()->orderByRaw('lower(name)')->pluck('name', 'id')->map(static fn ($n) => (string) $n)->all();
    }

    /** O arquivo desta conversa com o Orvya IA, pelo nome. @return array{name: string, key: string} */
    private static function chatFile(string $name): array
    {
        $files = OfficeChatScope::files();
        foreach ([$name, pathinfo($name, PATHINFO_FILENAME)] as $i => $wanted) {
            foreach ($files as $f) {
                if (self::fold($i === 0 ? $f['name'] : pathinfo($f['name'], PATHINFO_FILENAME)) === self::fold($wanted)) {
                    return ['name' => $f['name'], 'key' => $f['key']];
                }
            }
        }

        throw self::no('O arquivo «'.$name.'» não está nesta conversa.'.($files !== [] ? ' Arquivos: '.implode(', ', array_slice(array_unique(array_column($files, 'name')), 0, 15)).'.' : ''));
    }

    /** @param array<string, mixed> $file */
    private function chatBytes(array $file): string
    {
        if (! OfficeChatScope::ownKey((string) ($file['key'] ?? ''))) {
            throw self::no('Arquivo da conversa inválido.');
        }
        try {
            return Crypto::decryptBuffer($this->storage->getBuffer((string) $file['key']));
        } catch (Throwable) {
            throw self::no('«'.($file['name'] ?? 'arquivo').'» não está mais disponível na conversa. Anexe de novo.');
        }
    }

    private static function requireCoordinator(string $what): void
    {
        if (! Permissions::can(Ctx::member(), 'records.editOthers')) {
            throw self::no("Só administradores e coordenadores $what.");
        }
    }
}
