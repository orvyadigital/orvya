<?php

namespace App\Modules\WhatsApp\Qr;

use GuzzleHttp\Exception\ConnectException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Cliente do WAHA (WhatsApp HTTP API, motor GOWS), só na rede interna do Docker: um aparelho conectado por número, como o
 * WhatsApp Web. Nada aqui repete um envio nem reinicia a sessão por conta própria: as duas coisas contam contra o número.
 */
class WahaClient
{
    public const EVENTS = ['session.status', 'message.any', 'message.ack', 'message.reaction', 'message.edited', 'message.revoked'];

    /** Só com os grupos ligados: entrada e saída de pessoas, mudanças nos dados e quem recebeu e leu cada mensagem. */
    public const GROUP_EVENTS = ['message.ack.group', 'group.v2.join', 'group.v2.update', 'group.v2.participants'];

    public const MAX_MEDIA_BYTES = 100 * 1024 * 1024;

    public const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

    public function __construct(private string $url, #[\SensitiveParameter] private string $key, private string $session) {}

    private function http(int $timeout): PendingRequest
    {
        return Http::baseUrl($this->url)->withHeaders(['X-Api-Key' => $this->key])->acceptJson()->withoutRedirecting()->connectTimeout(5)->timeout($timeout);
    }

    /** @param array<string, mixed> $data @return array<mixed> */
    private function call(string $method, string $path, array $data = [], int $timeout = 15, bool $sends = false): array
    {
        try {
            $res = $this->http($timeout)->{$method}($path, $data);
        } catch (ConnectionException $e) {
            // Conexão que nem abriu: nada chegou ao serviço. Depois dela, ou no prazo que acaba sem resposta, a mensagem pode ter saído.
            $unopened = $e->getPrevious() instanceof ConnectException && ! str_contains($e->getMessage(), 'Operation timed out');
            throw new WahaException('Sem resposta do serviço em '.$this->hide($path).'.', unconfirmed: $sends && ! $unopened);
        }

        return (array) ($this->check($res, $path, $sends)->json() ?? []);
    }

    private function check(Response $res, string $path, bool $sends = false): Response
    {
        if ($res->successful()) {
            return $res;
        }
        // 4xx: {"error": "..."} ou {"message": "..."}; 500: {"exception": {"message": "server returned error 463"}}.
        $text = $res->json('exception.message') ?? $res->json('error') ?? $res->json('message') ?? '';
        $text = is_string($text) ? $text : (string) json_encode($text);
        // Sessão parada: 422 {"status": "STOPPED", "expected": ["WORKING"]}. Sessão que não existe: 422 ou 404.
        $down = ($res->status() === 422 && ($res->json('expected') !== null || str_contains($text, 'does not exist'))) || ($res->status() === 404 && stripos($text, 'session') !== false);
        $restriction = WahaException::restrictionIn($text);

        throw new WahaException('O serviço respondeu '.$res->status().' em '.$this->hide($path).': '.mb_substr((string) preg_replace('/\d{6,}/', '#', $text), 0, 200), $res->status(), $restriction,
            // Tempo esgotado do lado de lá: a mensagem pode ter saído.
            unconfirmed: $sends && $restriction === null && ! $down && ($res->status() === 504 || stripos($text, 'timeout') !== false || stripos($text, 'timed out') !== false),
            sessionDown: $down, overLimit: $res->status() === 429 || stripos($text, 'rate-overlimit') !== false);
    }

    /** Telefones não vão para o registro. */
    private function hide(string $path): string
    {
        return (string) preg_replace('/\d{6,}/', '#', $path);
    }

    private function own(string $path): string
    {
        return '/api/'.rawurlencode($this->session).$path;
    }

    // ---------------------------------------------------------------- sessão

    /** Versão do serviço: confere o endereço e a chave. @return array<string, mixed> */
    public function version(): array
    {
        return $this->call('get', '/api/server/version', timeout: 8);
    }

    /** @return array<string, mixed>|null null: a sessão não existe no serviço */
    public function info(): ?array
    {
        try {
            return $this->call('get', '/api/sessions/'.rawurlencode($this->session), timeout: 8);
        } catch (WahaException $e) {
            if ($e->status === 404) {
                return null;
            }
            throw $e;
        }
    }

    /** @return array<string, mixed> */
    private static function config(string $webhook, #[\SensitiveParameter] string $secret, bool $groups): array
    {
        return [
            // Status, canais e listas de transmissão não interessam ao atendimento, e cada um é tráfego a mais no número.
            'ignore' => ['status' => true, 'channels' => true, 'broadcast' => true, 'groups' => ! $groups],
            'gows' => ['storage' => ['messages' => true, 'chats' => true, 'contacts' => true, 'groups' => $groups, 'messageSecrets' => true, 'labels' => false]],
            'webhooks' => [[
                'url' => $webhook, 'events' => self::events($groups), 'hmac' => ['key' => $secret],
                'retries' => ['policy' => 'exponential', 'delaySeconds' => 3, 'attempts' => 8],
            ]],
        ];
    }

    /** @return list<string> */
    private static function events(bool $groups): array
    {
        return $groups ? [...self::EVENTS, ...self::GROUP_EVENTS] : self::EVENTS;
    }

    /** A sessão foi configurada antes de o Orvya acompanhar os grupos. @param array<string, mixed> $info */
    public static function lacksGroupEvents(array $info): bool
    {
        $events = $info['config']['webhooks'][0]['events'] ?? null;

        return is_array($events) && array_diff(self::GROUP_EVENTS, $events) !== [];
    }

    /** Cria a sessão ou retoma a que existe. A que já está em pé só é tocada se a escolha dos grupos mudou. */
    public function start(string $webhook, #[\SensitiveParameter] string $secret, bool $groups): void
    {
        $info = $this->info();
        if ($info === null) {
            $this->call('post', '/api/sessions', ['name' => $this->session, 'start' => true, 'config' => self::config($webhook, $secret, $groups)], 30);

            return;
        }
        $status = $info['status'] ?? null;
        if ($status === 'FAILED') {
            // Para o serviço, a sessão que falhou ainda está em pé: sem parar antes, iniciar não faz nada.
            $this->stop();
        }
        if (($info['config']['ignore']['groups'] ?? null) !== ! $groups || ($groups && self::lacksGroupEvents($info))) {
            $this->configure($webhook, $secret, $groups);
        }
        if (in_array($status, ['STOPPED', 'FAILED'], true)) {
            $this->call('post', '/api/sessions/'.rawurlencode($this->session).'/start', timeout: 30);
        }
    }

    /** Muda a configuração. O serviço refaz a ligação uma vez, sem parear de novo: só chamar quando algo mudou. */
    public function configure(string $webhook, #[\SensitiveParameter] string $secret, bool $groups): void
    {
        $this->call('put', '/api/sessions/'.rawurlencode($this->session), ['config' => self::config($webhook, $secret, $groups)], 30);
    }

    public function stop(): void
    {
        $this->ignoringMissing(fn () => $this->call('post', '/api/sessions/'.rawurlencode($this->session).'/stop', timeout: 20));
    }

    /** Tira o aparelho da lista do celular e apaga a sessão com o que ela guardava. */
    public function remove(): void
    {
        try {
            $this->ignoringMissing(fn () => $this->call('post', '/api/sessions/'.rawurlencode($this->session).'/logout', timeout: 20));
        } catch (WahaException) {
            // Sessão que já caiu não sai do celular, mas é apagada do mesmo jeito.
        }
        $this->ignoringMissing(fn () => $this->call('delete', '/api/sessions/'.rawurlencode($this->session), timeout: 20));
    }

    private function ignoringMissing(callable $call): void
    {
        try {
            $call();
        } catch (WahaException $e) {
            if ($e->status !== 404) {
                throw $e;
            }
        }
    }

    /** Imagem do QR Code do momento, como `data:`. */
    public function qr(): ?string
    {
        try {
            $r = $this->call('get', $this->own('/auth/qr'), ['format' => 'image'], 10);
        } catch (WahaException $e) {
            // Entre um código e outro, ou lido agora mesmo.
            if ($e->status === 422 || $e->status === 404) {
                return null;
            }
            throw $e;
        }
        $mime = (string) ($r['mimetype'] ?? 'image/png');
        $data = (string) ($r['data'] ?? '');

        return $mime === 'image/png' && preg_match('#^[A-Za-z0-9+/=]+$#D', $data) ? 'data:image/png;base64,'.$data : null;
    }

    public function requestCode(string $phone): string
    {
        return (string) ($this->call('post', $this->own('/auth/request-code'), ['phoneNumber' => $phone], 20)['code'] ?? '');
    }

    /** @return array{active: bool, endsAt: ?int} bloqueio para iniciar conversas */
    public function timelock(): array
    {
        $r = $this->call('get', '/api/sessions/'.rawurlencode($this->session).'/timelock', timeout: 10);

        return ['active' => ($r['isActive'] ?? false) === true, 'endsAt' => is_numeric($r['timeEnforcementEnds'] ?? null) ? (int) $r['timeEnforcementEnds'] : null];
    }

    /** @return array{capped: bool, endsAt: ?int} cota de conversas novas */
    public function capping(): array
    {
        $r = $this->call('get', '/api/sessions/'.rawurlencode($this->session).'/capping', timeout: 10);

        return ['capped' => ($r['cappingStatus'] ?? null) === 'CAPPED', 'endsAt' => is_numeric($r['cycleEnd'] ?? null) ? (int) $r['cycleEnd'] : null];
    }

    /** Nomes de todas as sessões do serviço. @return list<string> */
    public function sessions(): array
    {
        return array_values(array_filter(array_map(static fn ($s) => $s['name'] ?? null, self::rows($this->call('get', '/api/sessions', ['all' => 'true']))), 'is_string'));
    }

    // ---------------------------------------------------------------- leitura

    /** @return list<array<string, mixed>> das conversas mais recentes para as mais antigas */
    public function chats(int $limit, int $offset): array
    {
        return self::rows($this->call('get', $this->own('/chats'), ['limit' => $limit, 'offset' => $offset, 'sortBy' => 'conversationTimestamp', 'sortOrder' => 'desc', 'merge' => 'true'], 60));
    }

    /** @return list<array<string, mixed>> */
    public function messages(string $chatId, int $limit, int $since): array
    {
        return self::rows($this->call('get', $this->own('/chats/'.rawurlencode($chatId).'/messages'), ['limit' => $limit, 'offset' => 0, 'downloadMedia' => 'false', 'sortOrder' => 'desc', 'merge' => 'true', 'filter.timestamp.gte' => $since], 60));
    }

    /** @return list<array<string, mixed>> agenda guardada na sessão */
    public function contacts(int $limit, int $offset): array
    {
        return self::rows($this->call('get', '/api/contacts/all', ['session' => $this->session, 'limit' => $limit, 'offset' => $offset], 60));
    }

    /** Telefone de quem o WhatsApp identifica só pelo código interno (`…@lid`). */
    public function phoneOf(string $lid): ?string
    {
        try {
            $pn = $this->call('get', $this->own('/lids/'.rawurlencode($lid)), timeout: 8)['pn'] ?? null;
        } catch (WahaException) {
            return null;
        }

        return is_string($pn) && $pn !== '' ? $pn : null;
    }

    /** Endereço de um telefone no WhatsApp, ou null para quem não tem conta. @return array{waId: ?string, bsuid: ?string, chatId: string}|null */
    public function find(string $phone): ?array
    {
        $r = $this->call('get', '/api/contacts/check-exists', ['phone' => $phone, 'session' => $this->session], 15);
        if (($r['numberExists'] ?? false) !== true || ! is_string($r['chatId'] ?? null)) {
            return null;
        }
        $chat = QrMessage::chat($r['chatId'], is_string($r['pn'] ?? null) ? $r['pn'] : null, static fn () => null);

        return $chat === null || $chat['isGroup'] ? null : ['waId' => $chat['waId'] ?? $phone, 'bsuid' => $chat['bsuid'], 'chatId' => $chat['chatId']];
    }

    // ---------------------------------------------------------------- grupos

    private function group(string $chatId, string $path = ''): string
    {
        return $this->own('/groups/'.rawurlencode($chatId).$path);
    }

    /** Grupos de que o número participa, com os membros, da cópia do próprio serviço. @return list<array<string, mixed>> */
    public function groups(int $limit, int $offset): array
    {
        return self::rows($this->call('get', $this->own('/groups'), ['limit' => $limit, 'offset' => $offset, 'sortBy' => 'id', 'sortOrder' => 'asc'], 60));
    }

    /** @return array<string, mixed> nome, descrição, permissões e membros */
    public function groupInfo(string $chatId): array
    {
        return ['JID' => $chatId] + $this->call('get', $this->group($chatId), timeout: 15);
    }

    /** @param list<string> $participants @return array<string, mixed> */
    public function createGroup(string $name, array $participants): array
    {
        return $this->call('post', $this->own('/groups'), ['name' => $name, 'participants' => self::people($participants)], 40, true);
    }

    /** @param 'subject'|'description' $field */
    public function setGroupText(string $chatId, string $field, string $value): void
    {
        $this->call('put', $this->group($chatId, '/'.$field), [$field => $value], 20);
    }

    /** @param 'info-admin-only'|'messages-admin-only'|'member-add-mode'|'member-share-history-mode'|'membership-approval' $setting */
    public function setGroupSetting(string $chatId, string $setting, bool $value): void
    {
        $field = ['member-add-mode' => 'membersCanAddNewMember', 'member-share-history-mode' => 'membersCanShareHistory', 'membership-approval' => 'newMembersApprovalRequired'][$setting] ?? 'adminsOnly';
        $this->call('put', $this->group($chatId, '/settings/security/'.$setting), [$field => $value], 20);
    }

    /** Foto em JPEG; sem ela, tira a que existe. */
    public function setGroupPhoto(string $chatId, ?string $jpeg): void
    {
        $jpeg === null ? $this->call('delete', $this->group($chatId, '/picture'), timeout: 30)
            : $this->call('put', $this->group($chatId, '/picture'), ['file' => ['mimetype' => 'image/jpeg', 'filename' => 'foto.jpg', 'data' => base64_encode($jpeg)]], 40);
    }

    /**
     * @param  'participants/add'|'participants/remove'|'admin/promote'|'admin/demote'  $action
     * @param  list<string>  $participants
     * @return list<array<string, mixed>> cada pessoa, com `Error` quando o WhatsApp recusou
     */
    public function changeGroupPeople(string $chatId, string $action, array $participants): array
    {
        return self::rows($this->call('post', $this->group($chatId, '/'.$action), ['participants' => self::people($participants)], 40));
    }

    /** Pedidos para entrar no grupo. @return list<array<string, mixed>> */
    public function joinRequests(string $chatId): array
    {
        return self::rows($this->call('get', $this->group($chatId, '/participants/join-requests'), timeout: 15));
    }

    public function answerJoinRequest(string $chatId, string $participant, bool $approve): void
    {
        $this->call('post', $this->group($chatId, '/participants/join-requests/'.($approve ? 'approve' : 'reject')), ['participants' => self::people([$participant])], 20);
    }

    /** Link de convite; `$renew` invalida o anterior. */
    public function inviteLink(string $chatId, bool $renew): string
    {
        $path = $this->group($chatId, '/invite-code'.($renew ? '/revoke' : ''));
        try {
            $res = $this->check($renew ? $this->http(20)->post($path) : $this->http(20)->get($path), $path);
        } catch (ConnectionException) {
            throw new WahaException('Sem resposta do serviço em '.$this->hide($path).'.');
        }
        // O serviço devolve só o texto, com ou sem o endereço na frente.
        $code = trim($res->body(), " \t\r\n\"");
        $code = str_starts_with($code, 'https://chat.whatsapp.com/') ? substr($code, 26) : $code;
        if (! preg_match('/^[A-Za-z0-9_-]{10,40}$/D', $code)) {
            throw new WahaException('Link do grupo em formato desconhecido.');
        }

        return 'https://chat.whatsapp.com/'.$code;
    }

    public function leaveGroup(string $chatId): void
    {
        $this->call('post', $this->group($chatId, '/leave'), timeout: 20);
    }

    /** @param list<string> $ids @return list<array{id: string}> */
    private static function people(array $ids): array
    {
        return array_map(static fn ($id) => ['id' => $id], $ids);
    }

    /** @param array<mixed> $r @return list<array<string, mixed>> */
    private static function rows(array $r): array
    {
        return array_values(array_filter($r, 'is_array'));
    }

    /** Foto do perfil, ou null para quem não tem ou não a mostra. @return array{bytes: string, mime: string}|null */
    public function photo(string $chatId): ?array
    {
        $url = $this->call('get', '/api/contacts/profile-picture', ['contactId' => $chatId, 'refresh' => 'false', 'session' => $this->session], 15)['profilePictureURL'] ?? null;
        // O endereço vem de fora: só o servidor de imagens do WhatsApp.
        if (! is_string($url) || parse_url($url, PHP_URL_SCHEME) !== 'https' || ! preg_match('/(^|\.)whatsapp\.net$/D', (string) parse_url($url, PHP_URL_HOST))) {
            return null;
        }
        try {
            $res = Http::withoutRedirecting()->connectTimeout(5)->timeout(20)->get($url);
        } catch (ConnectionException) {
            throw new WahaException('Foto do perfil não baixada.');
        }
        $bytes = $res->successful() ? $res->body() : '';
        $mime = $bytes !== '' && strlen($bytes) <= self::MAX_PHOTO_BYTES ? (string) (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes) : '';

        return in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true) ? ['bytes' => $bytes, 'mime' => $mime] : null;
    }

    /** Arquivo de uma mensagem, baixado do WhatsApp na hora. @return array{bytes: string, mime: string} */
    public function media(string $messageId): array
    {
        [, $chatId] = explode('_', $messageId, 3) + [1 => ''];
        $r = $this->call('get', $this->own('/chats/'.rawurlencode($chatId).'/messages/'.rawurlencode($messageId)), ['downloadMedia' => 'true'], 120);
        // O endereço devolvido é o do próprio serviço: só o caminho é aproveitado, para a chave não sair dele.
        $path = is_string($r['media']['url'] ?? null) ? (string) parse_url($r['media']['url'], PHP_URL_PATH) : '';
        if (! str_starts_with($path, '/api/files/') || str_contains($path, '..')) {
            throw new WahaException('Arquivo não entregue pelo serviço.', 404);
        }
        try {
            $res = $this->check($this->http(120)->accept('*/*')->get($path), $path);
        } catch (ConnectionException) {
            throw new WahaException('Sem resposta no download do arquivo.');
        }
        if (strlen($res->body()) > self::MAX_MEDIA_BYTES) {
            throw new WahaException('Arquivo acima do limite.', 413);
        }

        return ['bytes' => $res->body(), 'mime' => (string) ($r['media']['mimetype'] ?? $res->header('Content-Type'))];
    }

    // ---------------------------------------------------------------- envio

    /** ID criado antes do envio: gravado primeiro, liga a confirmação à mensagem mesmo se a resposta se perder. */
    public function newId(): string
    {
        return (string) ($this->call('get', $this->own('/new-message-id'), timeout: 8)['id'] ?? '');
    }

    /**
     * @param  'sendText'|'sendImage'|'sendVideo'|'sendVoice'|'sendFile'|'sendSticker'|'sendLocation'|'sendContactVcard'  $kind
     * @param  array<string, mixed>  $body
     * @return string ID da mensagem
     */
    public function send(string $kind, string $chatId, array $body): string
    {
        $r = $this->call('post', '/api/'.$kind, ['session' => $this->session, 'chatId' => $chatId] + $body, isset($body['file']) ? 90 : 30, true);
        $id = QrMessage::shortId($r['id'] ?? null) ?? QrMessage::shortId($r['_data']['id'] ?? null);

        return $id ?? throw new WahaException('Envio sem o ID da mensagem.', unconfirmed: true);
    }

    /** @return ?string ID da reação: a situação que chega depois é dela */
    public function react(string $messageId, string $emoji): ?string
    {
        return QrMessage::shortId($this->call('put', '/api/reaction', ['session' => $this->session, 'messageId' => $messageId, 'reaction' => $emoji], 20, true)['id'] ?? null);
    }

    /** @param list<string> $messageIds */
    public function seen(string $chatId, array $messageIds): void
    {
        $this->call('post', '/api/sendSeen', ['session' => $this->session, 'chatId' => $chatId, 'messageIds' => $messageIds], 10);
    }

    /** "Digitando…": falhar aqui não impede o envio. */
    public function typing(string $chatId, bool $on): void
    {
        try {
            $this->call('post', $on ? '/api/startTyping' : '/api/stopTyping', ['session' => $this->session, 'chatId' => $chatId], 8);
        } catch (WahaException) {
        }
    }
}
