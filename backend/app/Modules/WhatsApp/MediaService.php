<?php

namespace App\Modules\WhatsApp;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Jobs\JobHandle;
use App\Core\Jobs\JobsService;
use App\Core\Services\StorageService;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\Tenants\PlanLimitsService;
use App\Modules\WhatsApp\Qr\QrConnection;
use App\Modules\WhatsApp\Qr\WahaException;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

/** Arquivos recebidos: baixados da Meta para o armazenamento do escritório, onde a tela os abre com a permissão da conversa. */
class MediaService
{
    public const JOB = 'whatsapp.media.download';

    public const JOB_REMOVE = 'whatsapp.media.remove';

    /** Abrem na própria conversa; o resto só baixa. */
    private const INLINE = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/3gpp', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'application/pdf'];

    public function __construct(
        private ConnectionService $connections,
        private WhatsAppAccess $access,
        private StorageService $storage,
        private PlanLimitsService $limits,
        private JobsService $jobs,
        private Transcriber $transcriber,
    ) {}

    public function download(string $messageId, JobHandle $job): void
    {
        $m = WhatsAppMessage::query()->where('id', $messageId)->first();
        if (! $m || $m->mediaStatus !== 'PENDING' || ! $m->mediaId) {
            return;
        }
        $conversation = WhatsAppConversation::query()->where('id', $m->conversationId)->firstOrFail();
        $c = WhatsAppConnection::query()->where('id', $conversation->connectionId)->firstOrFail();
        try {
            $file = $c->mode === 'QR' ? app(QrConnection::class)->client($c)->media($m->mediaId) : $this->connections->client($c)->download($m->mediaId);
            $key = $this->storage->key($m->tenantId, 'whatsapp/'.$conversation->id, (string) $m->mediaName);
            $mime = mb_substr(trim(explode(';', $file['mime'])[0]), 0, 120) ?: 'application/octet-stream';
            $this->storage->put($key, $file['bytes'], $mime);
        } catch (Throwable $e) {
            // Recusa do WhatsApp ou número desconectado não mudam ao repetir; o resto (rede, armazenamento) tenta até a última vez.
            $final = match (true) {
                $e instanceof MetaException => ! $e->transient() && ! $e->network(),
                $e instanceof WahaException => ! $e->transient(),
                default => $e instanceof AppError,
            };
            if (! $final && $job->attemptsMade + 1 < $job->maxAttempts) {
                throw $e;
            }
            Log::warning("[WhatsApp] Arquivo da mensagem {$m->id} não baixado: ".$e->getMessage());
            $m->update(['mediaStatus' => 'FAILED']);
            $this->access->changed($c, $conversation->id);

            return;
        }
        // Dois jobs da mesma mensagem: só um fica com o arquivo.
        $won = WhatsAppMessage::query()->where('id', $m->id)->where('mediaStatus', 'PENDING')->update(['mediaKey' => $key, 'mediaMime' => $mime, 'mediaSize' => strlen($file['bytes']), 'mediaStatus' => 'READY']);
        if (! $won) {
            $this->storage->remove($key);

            return;
        }
        $this->limits->addStorage(strlen($file['bytes']), $m->tenantId);
        if ($m->direction === 'IN' && ! $m->isHistory && in_array($m->type, ['audio', 'voice'], true)) {
            $this->transcriber->queue($m->refresh(), $conversation);
        }
        $this->access->changed($c, $conversation->id);
    }

    /** Apaga os arquivos de uma caixa de entrada excluída. Repetir não faz mal: arquivo que já saiu não dá erro. @param list<string> $keys */
    public function remove(array $keys): void
    {
        $failed = null;
        foreach ($keys as $key) {
            try {
                $this->storage->remove($key);
            } catch (Throwable $e) {
                $failed = $e;
            }
        }
        if ($failed) {
            // A fila tenta de novo.
            throw $failed;
        }
    }

    /** Tenta baixar de novo um arquivo que falhou. */
    public function retry(string $messageId): void
    {
        $m = $this->visible($messageId);
        if ($m->mediaStatus !== 'FAILED' || ! $m->mediaId) {
            throw Errors::rule('WHATSAPP_MEDIA_GONE', 'Este arquivo não está mais disponível no WhatsApp. Peça ao cliente para enviar de novo.');
        }
        $m->update(['mediaStatus' => 'PENDING']);
        $this->jobs->enqueue(self::JOB, ['id' => $m->id], ['attempts' => 2]);
    }

    public function visible(string $messageId): WhatsAppMessage
    {
        $m = WhatsAppMessage::query()->where('id', $messageId)->first() ?? throw Errors::notFound('Mensagem não encontrada.');
        $this->access->conversation($m->conversationId);

        return $m;
    }

    public function response(string $messageId, bool $attachment): StreamedResponse
    {
        $m = $this->visible($messageId);
        if (! $m->mediaKey || $m->revokedAt !== null) {
            throw Errors::notFound('Arquivo não encontrado.');
        }

        return $this->stream($m->mediaKey, (string) $m->mediaMime, $m->mediaName ?? self::fallbackName($m), $attachment);
    }

    public function photo(string $conversationId): StreamedResponse
    {
        $key = $this->access->conversation($conversationId)->photoKey ?? throw Errors::notFound('Conversa sem foto.');
        $ext = strtolower(pathinfo($key, PATHINFO_EXTENSION));

        return $this->stream($key, ['png' => 'image/png', 'webp' => 'image/webp'][$ext] ?? 'image/jpeg', 'perfil', false);
    }

    public function stream(string $key, string $mime, string $name, bool $attachment): StreamedResponse
    {
        try {
            $file = $this->storage->get($key);
        } catch (Throwable) {
            throw Errors::notFound('Arquivo não encontrado no armazenamento.');
        }
        $inline = ! $attachment && in_array($mime, self::INLINE, true);
        $body = $file['body'];

        return new StreamedResponse(static function () use ($body) {
            while (! $body->eof() && ! connection_aborted()) {
                echo $body->read(65536);
                flush();
            }
            $body->close();
        }, 200, array_filter([
            'Content-Type' => in_array($mime, self::INLINE, true) ? $mime : 'application/octet-stream',
            'Content-Disposition' => ($inline ? 'inline' : 'attachment')."; filename*=UTF-8''".rawurlencode($name),
            'Content-Security-Policy' => 'sandbox', 'X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store',
            'Content-Length' => $file['size'] ? (string) $file['size'] : null,
        ]));
    }

    public static function fallbackName(WhatsAppMessage $m): string
    {
        $ext = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'video/mp4' => 'mp4', 'audio/ogg' => 'ogg', 'audio/mpeg' => 'mp3', 'audio/mp4' => 'm4a', 'application/pdf' => 'pdf'][$m->mediaMime] ?? 'bin';

        return 'whatsapp-'.$m->sentAt->copy()->setTimezone('America/Sao_Paulo')->format('Y-m-d-His').'.'.$ext;
    }
}
