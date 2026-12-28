<?php

namespace App\Modules\Messages;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Http\UploadFile;
use App\Core\Services\AuditService;
use App\Core\Services\StorageService;
use App\Models\MessageTemplate;
use App\Modules\Tenants\PlanLimitsService;
use App\Modules\WhatsApp\MediaService;
use App\Modules\WhatsApp\OutgoingFile;
use App\Modules\WhatsApp\WhatsAppAccess;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * Respostas rápidas usadas com a barra nas conversas do WhatsApp: os mesmos `MessageTemplate` do tipo `QUICK` de
 * Configurações › Modelos de mensagem, com atalho e anexo. São do escritório inteiro: quem atende algum número cria e
 * edita as próprias; administradores, todas.
 */
class QuickRepliesService
{
    public function __construct(private WhatsAppAccess $access, private StorageService $storage, private PlanLimitsService $limits, private AuditService $audit) {}

    private function assertCanUse(): void
    {
        if (! Ctx::member()->isAdmin && $this->access->connectionIds() === []) {
            throw Errors::forbidden('Só quem atende algum número de WhatsApp usa as respostas rápidas.');
        }
    }

    /** @return list<array<string, mixed>> */
    public function list(): array
    {
        $this->assertCanUse();

        return MessageTemplate::query()->where('kind', 'QUICK')->orderByRaw('lower(coalesce(shortcut, name))')->orderBy('id')->get()->map($this->view(...))->all();
    }

    /** @return array<string, mixed> */
    private function view(MessageTemplate $t): array
    {
        $a = is_array($t->attachment) ? $t->attachment : null;

        return [
            'id' => $t->id, 'shortcut' => $t->shortcut, 'name' => $t->name, 'body' => $t->body,
            'attachment' => $a ? ['name' => $a['name'] ?? 'arquivo', 'mime' => $a['mime'] ?? null, 'type' => $a['type'] ?? 'document', 'size' => $a['size'] ?? null] : null,
            'canEdit' => Ctx::member()->isAdmin || $t->createdById === Ctx::userId(), 'updatedAt' => $t->updatedAt->toIso8601String(),
        ];
    }

    /** @param array{shortcut: string, body: string, removeAttachment?: string|null} $b @return array<string, mixed> */
    public function save(?string $id, array $b, ?UploadFile $file): array
    {
        $this->assertCanUse();
        $t = $id !== null ? $this->editable($id) : null;
        if (! $t && MessageTemplate::query()->count() >= Schemas::MAX_TEMPLATES) {
            throw Errors::rule('MESSAGE_TEMPLATE_LIMIT', 'O escritório pode ter até '.Schemas::MAX_TEMPLATES.' modelos e respostas rápidas.');
        }
        $old = is_array($t?->attachment) ? $t->attachment : null;
        $checked = $file ? OutgoingFile::from($file->buffer, $file->originalname) : null;
        $keeps = $checked || ($old && ($b['removeAttachment'] ?? null) !== '1');
        if ($b['body'] === '' && ! $keeps) {
            throw Errors::field('body', 'Escreva a mensagem ou anexe um arquivo.');
        }
        $attachment = $keeps ? $old : null;
        if ($checked) {
            $key = $this->storage->key(Ctx::tenantId(), 'quick-replies', $checked->name);
            $this->storage->put($key, $checked->bytes, $checked->mime);
            $this->limits->addStorage(strlen($checked->bytes));
            $attachment = ['key' => $key, 'name' => $checked->name, 'mime' => $checked->mime, 'type' => $checked->type, 'size' => strlen($checked->bytes)];
        }
        // Sem nome próprio (o cadastro pela conversa pede só o atalho), o nome acompanha o atalho.
        $name = $t && $t->name !== $t->shortcut ? $t->name : $b['shortcut'];
        $data = ['kind' => 'QUICK', 'name' => $name, 'subject' => null, 'shortcut' => $b['shortcut'], 'body' => $b['body'], 'attachment' => $attachment];
        try {
            $t ? $t->update($data) : $t = MessageTemplate::query()->create($data + ['tenantId' => Ctx::tenantId(), 'createdById' => Ctx::userId()]);
        } catch (Throwable $e) {
            if ($checked) {
                $this->discard($attachment);
            }
            throw $e instanceof UniqueConstraintViolationException ? Errors::field('shortcut', 'Já existe uma resposta rápida com este atalho.') : $e;
        }
        if ($old && ($old['key'] ?? null) !== ($attachment['key'] ?? null)) {
            $this->discard($old);
        }
        $this->audit->log(['action' => $id === null ? 'message.template.create' : 'message.template.update', 'entity' => 'MessageTemplate', 'entityId' => $t->id,
            'after' => ['kind' => 'QUICK', 'shortcut' => $t->shortcut, 'body' => $t->body, 'attachment' => $attachment['name'] ?? null]]);

        return $this->view($t->refresh());
    }

    public function remove(string $id): void
    {
        $this->assertCanUse();
        $t = $this->editable($id);
        $t->delete();
        $this->discard($t->attachment);
        $this->audit->log(['action' => 'message.template.delete', 'entity' => 'MessageTemplate', 'entityId' => $id, 'before' => ['kind' => 'QUICK', 'shortcut' => $t->shortcut, 'name' => $t->name]]);
    }

    public function file(string $id): Response
    {
        $this->assertCanUse();
        $a = MessageTemplate::query()->where('id', $id)->where('kind', 'QUICK')->first()?->attachment;
        if (! is_array($a) || empty($a['key'])) {
            throw Errors::notFound('Anexo não encontrado.');
        }

        return app(MediaService::class)->stream((string) $a['key'], (string) ($a['mime'] ?? ''), (string) ($a['name'] ?? 'arquivo'), false);
    }

    private function editable(string $id): MessageTemplate
    {
        $t = MessageTemplate::query()->where('id', $id)->where('kind', 'QUICK')->first() ?? throw Errors::notFound('Resposta rápida não encontrada.');
        if (! Ctx::member()->isAdmin && $t->createdById !== Ctx::userId()) {
            throw Errors::forbidden('Só quem criou a resposta rápida ou um administrador pode alterá-la.');
        }

        return $t;
    }

    /** Arquivo que saiu de uso. */
    public function discard(mixed $attachment): void
    {
        if (! is_array($attachment) || empty($attachment['key'])) {
            return;
        }
        try {
            $this->storage->remove((string) $attachment['key']);
            $this->limits->addStorage(-(int) ($attachment['size'] ?? 0));
        } catch (Throwable $e) {
            Log::warning('[Mensagens] Anexo de resposta rápida não apagado: '.$e->getMessage());
        }
    }
}
