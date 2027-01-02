<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Errors\AppError;
use App\Core\Jobs\JobsService;
use App\Core\Services\StorageService;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\WhatsApp\ConversationLog;
use App\Modules\WhatsApp\MediaService;
use App\Modules\WhatsApp\WhatsAppAccess;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Fila de envio de cada número conectado por QR Code: uma mensagem por vez, na ordem, com "digitando" antes e um intervalo
 * variável depois, como uma pessoa no celular. A mensagem espera em `SENDING`, sem `wamid`; o `wamid` é gravado antes de falar
 * com o WhatsApp, e a partir daí ela **nunca** é repetida.
 *
 * Cada etapa é um job curto: a espera fica na fila, e não segurando um processo.
 */
class QrSender
{
    public const JOB = 'whatsapp.qr.send';

    /** Mensagem parada na fila há mais tempo que isto não sai: o cliente leria fora de hora. */
    public const MAX_WAIT_MINUTES = 10;

    private const LOCK_SECONDS = 180;

    private const SCHEDULED = 'whatsapp:qr:scheduled:';

    private const NEXT = 'whatsapp:qr:next:';

    private const TYPED = 'whatsapp:qr:typed:';

    public function __construct(private QrConnection $sessions, private WhatsAppAccess $access, private StorageService $storage, private JobsService $jobs, private ConversationLog $log) {}

    /** Põe a fila do número para andar. Um pedido já marcado vale por todos. */
    public function queue(WhatsAppConnection $c, int $delayMs = 0): void
    {
        $key = self::SCHEDULED.$c->id;
        if (! Cache::add($key, 1, intdiv($delayMs, 1000) + 30)) {
            return;
        }
        try {
            $this->jobs->enqueue(self::JOB, ['id' => $c->id, '__tenantId' => $c->tenantId], ['attempts' => 1, 'delay' => $delayMs, 'removeOnComplete' => ['age' => 600]]);
        } catch (Throwable $e) {
            // A rotina de minuto (`resume`) recolhe.
            Cache::forget($key);
            Log::warning('[WhatsApp] Envio não enfileirado: '.$e->getMessage());
        }
    }

    public function resume(WhatsAppConnection $c): void
    {
        $waiting = WhatsAppMessage::admin()->where('tenantId', $c->tenantId)->where('status', 'SENDING')->whereNull('wamid')->where('createdAt', '<', Carbon::now()->subSeconds(20))
            ->whereIn('conversationId', WhatsAppConversation::admin()->where('connectionId', $c->id)->where('lastMessageAt', '>', Carbon::now()->subHour())->select('id'))->exists();
        if ($waiting) {
            $this->queue($c);
        }
    }

    public function run(string $connectionId): void
    {
        Cache::forget(self::SCHEDULED.$connectionId);
        $c = WhatsAppConnection::query()->where('id', $connectionId)->where('mode', 'QR')->first();
        if (! $c) {
            return;
        }
        $lock = Cache::lock('whatsapp:qr:send:'.$c->id, self::LOCK_SECONDS);
        if (! $lock->get()) {
            $this->queue($c, 3000);

            return;
        }
        try {
            $wait = $this->step($c);
        } finally {
            $lock->release();
        }
        if ($wait !== null) {
            $this->queue($c, $wait);
        }
    }

    /** @return ?int milissegundos até a próxima etapa; null: nada esperando */
    private function step(WhatsAppConnection $c): ?int
    {
        $m = WhatsAppMessage::query()->where('status', 'SENDING')->whereNull('wamid')
            ->whereIn('conversationId', WhatsAppConversation::query()->where('connectionId', $c->id)->where('lastMessageAt', '>', Carbon::now()->subHour())->select('id'))
            ->orderBy('seq')->first();
        if (! $m) {
            return null;
        }
        $conversation = WhatsAppConversation::query()->where('id', $m->conversationId)->firstOrFail();
        $refusal = match (true) {
            $c->status !== 'ACTIVE' => 'O número perdeu a conexão antes do envio. A mensagem não saiu.',
            $m->createdAt->lt(Carbon::now()->subMinutes(self::MAX_WAIT_MINUTES)) => 'A mensagem esperou demais na fila e não saiu. Envie de novo.',
            $conversation->blockedAt !== null => 'O contato foi bloqueado antes do envio. A mensagem não saiu.',
            default => null,
        };
        if ($refusal !== null) {
            $this->failed($c, $m, $refusal);

            return 0;
        }
        $now = (int) Carbon::now()->getTimestampMs();
        $next = (int) Cache::get(self::NEXT.$c->id, 0);
        if ($next > $now) {
            return $next - $now;
        }
        try {
            $client = $this->sessions->client($c);
        } catch (AppError) {
            $this->failed($c, $m, 'O número está sem conexão com o WhatsApp. A mensagem não saiu.');

            return 0;
        }
        if (Cache::add(self::TYPED.$m->id, 1, 900)) {
            $client->typing((string) $conversation->chatId, true);

            return $this->pause($c, self::thinking($m));
        }
        $client->typing((string) $conversation->chatId, false);
        $this->send($c, $client, $conversation, $m);

        return $this->pause($c, random_int(1500, 4500));
    }

    private function pause(WhatsAppConnection $c, int $ms): int
    {
        Cache::put(self::NEXT.$c->id, (int) Carbon::now()->getTimestampMs() + $ms, 120);

        return $ms;
    }

    /** Tempo de quem escreve: cresce com o texto, com variação. */
    private static function thinking(WhatsAppMessage $m): int
    {
        $base = $m->type === 'text' ? 900 + 30 * mb_strlen((string) $m->body) : 1800;

        return (int) (max(1200, min(7000, $base)) * random_int(80, 125) / 100);
    }

    private function send(WhatsAppConnection $c, WahaClient $client, WhatsAppConversation $conversation, WhatsAppMessage $m): void
    {
        try {
            [$kind, $body] = $this->body($conversation, $m);
            // Só texto, localização e contato aceitam o ID criado antes; nos arquivos, ele vem na resposta.
            $id = in_array($kind, ['sendText', 'sendLocation', 'sendContactVcard'], true) ? $client->newId() : '';
        } catch (Throwable $e) {
            Log::warning("[WhatsApp] Mensagem {$m->id} não preparada: ".$e->getMessage());
            $this->failed($c, $m, $e instanceof WahaException ? $e->userMessage() : 'Não foi possível abrir o arquivo desta mensagem. Envie de novo.');

            return;
        }
        $claimed = WhatsAppMessage::query()->where('id', $m->id)->where('status', 'SENDING')->whereNull('wamid')
            ->update(['wamid' => QrMessage::wamid($c->id, $id !== '' ? $id : 'pendente-'.$m->id)]);
        if (! $claimed) {
            return;
        }
        try {
            $sent = $client->send($kind, (string) $conversation->chatId, $body + ($id !== '' ? ['id' => $id] : []));
            $wamid = QrMessage::wamid($c->id, $sent);
            // O eco do próprio envio, se chegou antes desta resposta, dá lugar à linha da tela.
            WhatsAppMessage::query()->where('wamid', $wamid)->where('id', '<>', $m->id)->delete();
            WhatsAppMessage::query()->where('id', $m->id)->update(['wamid' => $wamid]);
            // A confirmação de entrega pode ter chegado antes desta resposta.
            WhatsAppMessage::query()->where('id', $m->id)->whereIn('status', ['SENDING', 'UNCONFIRMED'])->update(['status' => 'SENT', 'errorText' => null]);
        } catch (WahaException $e) {
            Log::warning("[WhatsApp] Mensagem {$m->id} não enviada: ".$e->getMessage());
            $unsent = WhatsAppMessage::query()->where('id', $m->id)->where('status', 'SENDING')
                ->update(['status' => $e->unconfirmed ? 'UNCONFIRMED' : 'FAILED', 'errorCode' => $e->restriction, 'errorText' => $e->userMessage()] + ($id === '' ? ['wamid' => null] : []));
            if ($e->restriction !== null) {
                $this->sessions->restrictedBy($c, $e->restriction);
            }
            if ($unsent) {
                $this->log->unsent($c, $m->id);
            }
        }
        $this->access->changed($c, $conversation->id);
    }

    private function failed(WhatsAppConnection $c, WhatsAppMessage $m, string $text): void
    {
        if (WhatsAppMessage::query()->where('id', $m->id)->where('status', 'SENDING')->update(['status' => 'FAILED', 'errorText' => $text])) {
            $this->log->unsent($c, $m->id);
        }
        $this->access->changed($c, $m->conversationId);
    }

    /** @return array{0: string, 1: array<string, mixed>} */
    private function body(WhatsAppConversation $conversation, WhatsAppMessage $m): array
    {
        $quoted = $m->replyToWamid ? WhatsAppMessage::query()->where('wamid', $m->replyToWamid)->where('conversationId', $conversation->id)->first() : null;
        $reply = $quoted ? ['reply_to' => QrMessage::fullId($quoted, $conversation)] : [];
        $payload = (array) $m->payload;
        if ($m->mediaKey) {
            $mime = (string) $m->mediaMime;
            $file = ['mimetype' => $m->type === 'voice' ? 'audio/ogg; codecs=opus' : $mime, 'filename' => $m->mediaName ?? MediaService::fallbackName($m), 'data' => base64_encode($this->storage->getBuffer($m->mediaKey))];
            $caption = trim((string) $m->body) !== '' ? ['caption' => $m->body] : [];

            return match (true) {
                $m->type === 'voice' => ['sendVoice', ['file' => $file, 'convert' => false] + $reply],
                $m->type === 'image' && in_array($mime, ['image/jpeg', 'image/png'], true) => ['sendImage', ['file' => $file] + $caption + $reply],
                // Sem legenda, o serviço poria um texto de exemplo no vídeo.
                $m->type === 'video' && $mime === 'video/mp4' => ['sendVideo', ['file' => $file, 'convert' => false, 'caption' => (string) $m->body] + $reply],
                $m->type === 'sticker' && $mime === 'image/webp' => ['sendSticker', ['file' => $file] + $reply],
                default => ['sendFile', ['file' => $file] + $caption + $reply],
            };
        }

        return match ($m->type) {
            'location' => ['sendLocation', ['latitude' => (float) ($payload['latitude'] ?? 0), 'longitude' => (float) ($payload['longitude'] ?? 0), 'title' => (string) $m->body] + $reply],
            'contacts' => ['sendContactVcard', ['contacts' => array_map(static fn ($x) => ['vcard' => self::card((array) $x)], array_values((array) ($payload['contacts'] ?? [])))] + $reply],
            // Prévia de link faz o serviço abrir o endereço e muda a cara da mensagem: fica de fora.
            default => ['sendText', ['text' => (string) $m->body, 'linkPreview' => false] + self::mentions($payload) + $reply],
        };
    }

    /** Pessoas marcadas num grupo: vão no texto e nesta lista. @param array<string, mixed> $payload @return array<string, mixed> */
    private static function mentions(array $payload): array
    {
        // O serviço marca todos de uma vez, ou pessoa por pessoa.
        $ids = empty($payload['mentionAll']) ? array_values((array) ($payload['mentions'] ?? [])) : ['all'];

        return $ids === [] ? [] : ['mentions' => $ids];
    }

    /** @param array<string, mixed> $contact */
    private static function card(array $contact): string
    {
        $clean = static fn (mixed $v) => addcslashes(trim((string) preg_replace('/[\r\n]+/', ' ', (string) $v)), ',;\\');
        $lines = ['BEGIN:VCARD', 'VERSION:3.0', 'N:;'.$clean($contact['name'] ?? '').';;;', 'FN:'.$clean($contact['name'] ?? '')];
        foreach ((array) ($contact['phones'] ?? []) as $phone) {
            $digits = (string) preg_replace('/\D+/', '', (string) $phone);
            $lines[] = 'TEL;type=CELL;waid='.$digits.':+'.$digits;
        }

        return implode("\n", [...$lines, 'END:VCARD']);
    }
}
