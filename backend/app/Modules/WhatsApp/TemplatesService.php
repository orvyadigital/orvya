<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppTemplate;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Modelos aprovados pela Meta, os únicos que saem depois de 24 horas sem mensagem do cliente. O Orvya cria modelos de
 * texto; os que têm imagem, link variável ou outros recursos aparecem na lista, mas não são enviados daqui.
 */
class TemplatesService
{
    public function __construct(private WhatsAppAccess $access, private AuditService $audit) {}

    public static function status(string $meta): string
    {
        return match (strtoupper($meta)) {
            'APPROVED', 'REINSTATED', 'FLAGGED' => 'APPROVED',
            'REJECTED' => 'REJECTED', 'PAUSED' => 'PAUSED', 'DISABLED', 'LIMIT_EXCEEDED', 'ARCHIVED' => 'DISABLED',
            'PENDING_DELETION', 'DELETED' => 'DELETED',
            default => 'PENDING',
        };
    }

    /** Relê os modelos da conta. Falha não derruba quem chamou: a lista guardada continua valendo. */
    public function sync(WhatsAppConnection $c): bool
    {
        try {
            $rows = app(ConnectionService::class)->client($c)->templates($c->wabaId);
        } catch (MetaException $e) {
            Log::warning('[WhatsApp] Modelos não lidos: '.$e->getMessage());

            return false;
        }
        $seen = [];
        foreach ($rows as $r) {
            $id = (string) ($r['id'] ?? '');
            if ($id === '') {
                continue;
            }
            $seen[] = $id;
            WhatsAppTemplate::query()->updateOrCreate(['connectionId' => $c->id, 'metaId' => $id], [
                'tenantId' => $c->tenantId, 'name' => (string) ($r['name'] ?? ''), 'language' => (string) ($r['language'] ?? 'pt_BR'), 'category' => (string) ($r['category'] ?? 'UTILITY'),
                'status' => self::status((string) ($r['status'] ?? '')), 'parameterFormat' => strtoupper((string) ($r['parameter_format'] ?? 'POSITIONAL')) === 'NAMED' ? 'NAMED' : 'POSITIONAL',
                'components' => array_values((array) ($r['components'] ?? [])), 'rejectedReason' => isset($r['rejected_reason']) && $r['rejected_reason'] !== 'NONE' ? mb_substr((string) $r['rejected_reason'], 0, 200) : null,
            ]);
        }
        WhatsAppTemplate::query()->where('connectionId', $c->id)->whereNotIn('metaId', $seen)->delete();
        WhatsAppConnection::query()->where('id', $c->id)->update(['templatesSyncedAt' => Carbon::now()]);

        return true;
    }

    /** @return array{items: list<array<string, mixed>>, syncedAt: ?string} */
    public function list(string $connectionId, bool $refresh): array
    {
        $c = $this->access->connection($connectionId);
        $stale = ! $c->templatesSyncedAt || $c->templatesSyncedAt->lt(Carbon::now()->subHours($refresh ? 0 : 6));
        if ($stale && $c->status === 'ACTIVE' && $c->mode !== 'QR') {
            app(RateLimitService::class)->hit('whatsapp:templates:'.$c->id, 20, 600);
            $this->sync($c);
        }

        return [
            'items' => WhatsAppTemplate::query()->where('connectionId', $c->id)->where('status', '<>', 'DELETED')->orderByRaw("status <> 'APPROVED'")->orderBy('name')->get()->map(self::view(...))->all(),
            'syncedAt' => WhatsAppConnection::query()->where('id', $c->id)->first()?->templatesSyncedAt?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    public static function view(WhatsAppTemplate $t): array
    {
        $p = self::parts($t);
        $reminder = ReminderTemplates::is($t->name);

        return [
            'id' => $t->id, 'name' => $t->name, 'title' => $reminder ? ReminderTemplates::title($t->name) : Str::ucfirst(str_replace('_', ' ', (string) preg_replace('/_[a-z0-9]{5}$/D', '', $t->name))), 'language' => $t->language, 'category' => $t->category,
            'status' => $t->status, 'rejectedReason' => $t->rejectedReason, 'header' => $p['header'], 'body' => $p['body'], 'footer' => $p['footer'], 'buttons' => $p['buttons'],
            'variables' => self::variables($p['body']), 'sendable' => $t->status === 'APPROVED' && $p['supported'],
            // Criado pelo Orvya para o "Lembrar pelo WhatsApp", que escolhe e preenche sozinho.
            'reminder' => $reminder,
        ];
    }

    /** @return array{header: ?string, body: string, footer: ?string, buttons: list<string>, supported: bool} */
    private static function parts(WhatsAppTemplate $t): array
    {
        $out = ['header' => null, 'body' => '', 'footer' => null, 'buttons' => [], 'supported' => true];
        foreach (array_filter((array) $t->components, 'is_array') as $part) {
            $text = isset($part['text']) ? (string) $part['text'] : null;
            switch (strtoupper((string) ($part['type'] ?? ''))) {
                case 'BODY':
                    $out['body'] = (string) $text;
                    break;
                case 'HEADER':
                    $out['header'] = $text;
                    $out['supported'] = $out['supported'] && strtoupper((string) ($part['format'] ?? 'TEXT')) === 'TEXT' && ! str_contains((string) $text, '{{');
                    break;
                case 'FOOTER':
                    $out['footer'] = $text;
                    break;
                case 'BUTTONS':
                    foreach (array_filter((array) ($part['buttons'] ?? []), 'is_array') as $b) {
                        $out['buttons'][] = (string) ($b['text'] ?? '');
                        $out['supported'] = $out['supported'] && in_array($b['type'] ?? null, ['QUICK_REPLY', 'URL', 'PHONE_NUMBER'], true) && ! str_contains((string) ($b['url'] ?? ''), '{{');
                    }
                    break;
                default:
                    $out['supported'] = false;
            }
        }
        $out['supported'] = $out['supported'] && $out['body'] !== '';

        return $out;
    }

    /** @return list<string> na ordem do texto, sem repetir */
    public static function variables(string $body): array
    {
        preg_match_all('/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/', $body, $m);

        return array_values(array_unique($m[1]));
    }

    /** Texto como o cliente lê e o corpo para a Meta. @param array<string, string> $values @return array{0: string, 1: array<string, mixed>} */
    public function compose(WhatsAppTemplate $t, array $values): array
    {
        $p = self::parts($t);
        if (! $p['supported']) {
            throw Errors::field('templateId', 'Este modelo usa recursos que o Orvya não envia. Escolha outro.');
        }
        $params = [];
        $clean = [];
        foreach (self::variables($p['body']) as $name) {
            // A Meta recusa quebra de linha, tabulação e muitos espaços dentro do campo.
            $v = trim((string) preg_replace('/\s+/u', ' ', (string) ($values[$name] ?? '')));
            if ($v === '') {
                throw Errors::field('values.'.$name, 'Preencha todos os campos do modelo.');
            }
            $clean[$name] = $v = mb_substr($v, 0, 900);
            $params[] = ['type' => 'text', 'text' => $v] + ($t->parameterFormat === 'NAMED' ? ['parameter_name' => $name] : []);
        }
        $body = (string) preg_replace_callback('/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/', static fn ($m) => $clean[$m[1]], $p['body']);
        $text = implode("\n\n", array_filter([$p['header'] !== null ? '*'.$p['header'].'*' : null, $body, $p['footer']]));

        return [$text, ['name' => $t->name, 'language' => ['code' => $t->language]] + ($params === [] ? [] : ['components' => [['type' => 'body', 'parameters' => $params]]])];
    }

    /** @param array{title: string, category: string, body: string, footer?: ?string, examples: array<string, string>} $b @return array<string, mixed> */
    public function create(string $connectionId, array $b): array
    {
        $c = $this->access->connection($connectionId);
        $body = trim($b['body']);
        $variables = self::variables($body);
        if (preg_match('/^\{\{|\}\}[\s.,!?]*$/D', $body)) {
            throw Errors::field('body', 'A Meta não aceita campo no começo nem no fim do texto. Escreva algo antes e depois dele.');
        }
        foreach ($variables as $name) {
            if (! preg_match('/^[a-z][a-z_]{0,29}$/D', $name)) {
                throw Errors::field('body', "O campo {{{$name}}} deve ter só letras minúsculas, sem acento, e sublinhado.");
            }
            if (trim($b['examples'][$name] ?? '') === '') {
                throw Errors::field('examples.'.$name, 'Dê um exemplo para cada campo: a Meta usa na análise.');
            }
        }
        app(RateLimitService::class)->hit('whatsapp:template-create:'.Ctx::tenantId(), 30, 3600);
        $slug = trim((string) preg_replace('/[^a-z0-9]+/', '_', strtolower(Str::ascii($b['title']))), '_');
        $part = ['type' => 'BODY', 'text' => $body];
        if ($variables !== []) {
            $part['example'] = ['body_text_named_params' => array_map(static fn ($n) => ['param_name' => $n, 'example' => trim($b['examples'][$n])], $variables)];
        }
        $components = [$part];
        if (trim((string) ($b['footer'] ?? '')) !== '') {
            $components[] = ['type' => 'FOOTER', 'text' => trim((string) $b['footer'])];
        }
        // O nome não pode repetir o de um modelo excluído há menos de 30 dias: o sufixo evita a recusa.
        $payload = ['name' => mb_substr($slug ?: 'modelo', 0, 60).'_'.strtolower(Str::random(5)), 'language' => 'pt_BR', 'category' => $b['category'], 'components' => $components]
            + ($variables !== [] ? ['parameter_format' => 'named'] : []);
        try {
            $r = app(ConnectionService::class)->client($c)->createTemplate($c->wabaId, $payload);
        } catch (MetaException $e) {
            Log::warning('[WhatsApp] Modelo recusado: '.$e->getMessage());
            throw $e->toAppError();
        }
        $t = WhatsAppTemplate::query()->create([
            'tenantId' => $c->tenantId, 'connectionId' => $c->id, 'metaId' => (string) ($r['id'] ?? ''), 'name' => $payload['name'], 'language' => 'pt_BR', 'category' => (string) ($r['category'] ?? $b['category']),
            'status' => self::status((string) ($r['status'] ?? 'PENDING')), 'parameterFormat' => $variables !== [] ? 'NAMED' : 'POSITIONAL', 'components' => $components,
        ]);
        $this->audit->log(['action' => 'whatsapp.template.create', 'entity' => 'WhatsAppTemplate', 'entityId' => $t->id, 'after' => ['name' => $t->name, 'category' => $t->category]]);

        return self::view($t);
    }

    public function delete(string $connectionId, string $id): void
    {
        $c = $this->access->connection($connectionId);
        $t = WhatsAppTemplate::query()->where('id', $id)->where('connectionId', $c->id)->first() ?? throw Errors::notFound('Modelo não encontrado.');
        try {
            app(ConnectionService::class)->client($c)->deleteTemplate($c->wabaId, $t->name, $t->metaId);
        } catch (MetaException $e) {
            throw $e->toAppError();
        }
        // Outro número da mesma conta mostra o mesmo modelo.
        WhatsAppTemplate::query()->where('metaId', $t->metaId)->delete();
        $this->audit->log(['action' => 'whatsapp.template.delete', 'entity' => 'WhatsAppTemplate', 'entityId' => $id, 'before' => ['name' => $t->name]]);
    }
}
