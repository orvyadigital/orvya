<?php

namespace App\Modules\WhatsApp;

use App\Core\Errors\Errors;
use App\Core\Jobs\JobHandle;
use App\Core\Jobs\JobsService;
use App\Core\Services\RateLimitService;
use App\Core\Services\StorageService;
use App\Models\Matter;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;
use Throwable;

/**
 * Áudio em texto, pelo serviço externo configurado em Super Admin › Integrações. Vai só o som: nem nome, nem telefone,
 * nem escritório. Conversa ligada a processo em segredo de justiça não é transcrita.
 */
class Transcriber
{
    public const JOB = 'whatsapp.transcribe';

    private const URL = 'https://api.openai.com/v1/audio/transcriptions';

    private const MODEL = 'gpt-4o-mini-transcribe';

    private const MAX_BYTES = 24 * 1024 * 1024;

    public function __construct(private WhatsAppPlatform $platform, private JobsService $jobs, private StorageService $storage, private WhatsAppAccess $access) {}

    public static function secret(WhatsAppConversation $c): bool
    {
        return $c->matterId !== null && Matter::query()->where('id', $c->matterId)->where('judicialSecrecy', true)->exists();
    }

    public function queue(WhatsAppMessage $m, WhatsAppConversation $conversation): void
    {
        if ($this->platform->transcriptionKey() === null || self::secret($conversation) || (int) $m->mediaSize > self::MAX_BYTES) {
            $m->update(['transcriptStatus' => 'OFF']);

            return;
        }
        $m->update(['transcriptStatus' => 'PENDING']);
        $this->jobs->enqueue(self::JOB, ['id' => $m->id], ['attempts' => 3, 'backoff' => ['type' => 'exponential', 'delay' => 8000]]);
    }

    /** Pedido da pessoa, para áudio antigo ou que falhou. */
    public function request(WhatsAppMessage $m): void
    {
        $conversation = $this->access->conversation($m->conversationId);
        if (! in_array($m->type, ['audio', 'voice'], true) || $m->mediaStatus !== 'READY') {
            throw Errors::rule('WHATSAPP_NO_AUDIO', 'Este áudio não está disponível para transcrição.');
        }
        if ($this->platform->transcriptionKey() === null) {
            throw Errors::rule('WHATSAPP_TRANSCRIPTION_OFF', 'A transcrição de áudio não está disponível no momento.');
        }
        if (self::secret($conversation)) {
            throw Errors::rule('WHATSAPP_SECRECY', 'Conversa de processo em segredo de justiça não é transcrita.');
        }
        app(RateLimitService::class)->hit('whatsapp:transcribe:'.$m->tenantId, 120, 3600);
        if (! in_array($m->transcriptStatus, ['PENDING', 'DONE'], true)) {
            $this->queue($m, $conversation);
        }
    }

    public function run(string $messageId, JobHandle $job): void
    {
        $m = WhatsAppMessage::query()->where('id', $messageId)->first();
        $key = $this->platform->transcriptionKey();
        if (! $m || $m->transcriptStatus !== 'PENDING' || ! $m->mediaKey) {
            return;
        }
        $conversation = WhatsAppConversation::query()->where('id', $m->conversationId)->firstOrFail();
        // Conferido de novo: o processo pode ter sido ligado depois de o áudio entrar na fila.
        if ($key === null || self::secret($conversation)) {
            $m->update(['transcriptStatus' => 'OFF']);

            return;
        }
        $last = $job->attemptsMade + 1 >= $job->maxAttempts;
        $ext = ['audio/mpeg' => 'mp3', 'audio/mp4' => 'm4a'][$m->mediaMime] ?? 'ogg';
        try {
            $res = Http::withToken($key)->withHeaders(['User-Agent' => 'Orvya'])->connectTimeout(10)->timeout(90)
                ->attach('file', $this->storage->getBuffer($m->mediaKey), "audio.$ext")
                ->post(self::URL, ['model' => self::MODEL, 'language' => 'pt', 'response_format' => 'json']);
            $failure = $res->successful() ? null : 'HTTP '.$res->status();
        } catch (Throwable $e) {
            // Serviço sem resposta ou arquivo que o armazenamento não entregou: tenta até a última vez, e a tela deixa pedir de novo.
            $res = null;
            $failure = $e instanceof ConnectionException ? 'sem resposta' : $e::class;
        }
        if ($failure !== null) {
            Log::warning("[WhatsApp] Transcrição da mensagem {$m->id} falhou: $failure");
            if (! $last && ($res === null || $res->status() === 429 || $res->serverError())) {
                throw new RuntimeException('Transcrição indisponível: '.$failure);
            }
            $m->update(['transcriptStatus' => 'FAILED']);
        } else {
            $text = trim((string) $res->json('text'));
            $m->update($text === '' ? ['transcriptStatus' => 'FAILED'] : ['transcript' => mb_substr($text, 0, 20000), 'transcriptStatus' => 'DONE']);
        }
        $this->access->changed(WhatsAppConnection::query()->where('id', $conversation->connectionId)->firstOrFail(), $conversation->id);
    }
}
