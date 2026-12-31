<?php

namespace App\Modules\Captain\Claude;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Support\Crypto;
use App\Models\CaptainAccount;
use App\Modules\Captain\Office\OfficeLlmCli;
use App\Modules\Captain\Office\OfficeLlmException;
use App\Modules\Captain\Office\OfficePolicy;
use Illuminate\Support\Carbon;

/**
 * Assinatura do Claude de cada escritório. O administrador conecta a conta dele pelo `claude setup-token`, na janela do
 * Claude ({@see ClaudeSetup}). Com o token gravado, as respostas do Orvya IA desse escritório passam pelo plano dele
 * (Claude Code CLI, {@see OfficeLlmCli}), sem gastar créditos, e não pela chave de API da plataforma. O token fica cifrado
 * em CaptainAccount e nunca volta para a tela.
 */
class ClaudeConnections
{
    public function __construct(
        private ClaudeSetup $setup,
        private OfficeLlmCli $cli,
        private OfficePolicy $policy,
        private AuditService $audit,
    ) {}

    /** O escritório destas preferências tem a conta dele conectada? */
    public static function connected(CaptainAccount $a): bool
    {
        return $a->claudeTokenEnc !== null;
    }

    /** O token da conta, ou null quando ele não pode ser lido: o administrador conecta de novo. */
    public static function token(CaptainAccount $a): ?string
    {
        return Crypto::tryDecrypt((string) $a->claudeTokenEnc);
    }

    /** O mesmo, para quem só tem o escritório, dentro ou fora da sessão dele. */
    public function connectedTo(?string $tenantId): bool
    {
        return $tenantId !== null && CaptainAccount::admin()->where('tenantId', $tenantId)->whereNotNull('claudeTokenEnc')->exists();
    }

    /** Algum escritório tem a assinatura conectada (a triagem automática roda mesmo sem a chave da plataforma). */
    public function anyConnected(): bool
    {
        return CaptainAccount::admin()->whereNotNull('claudeTokenEnc')->exists();
    }

    /** @return array{enabled: bool, connected: bool, status: ?string, tokenLast4: ?string, connectedAt: ?string} */
    public function status(): array
    {
        $a = CaptainAccount::query()->first();
        $saved = $a !== null && self::connected($a);
        $connected = $saved && self::token($a) !== null;

        return [
            'enabled' => $this->policy->availableFor(Ctx::tenantId()),
            'connected' => $connected,
            'status' => $connected ? 'ACTIVE' : ($saved || $a?->claudeRefusedAt !== null ? 'RECONNECT_REQUIRED' : null),
            'tokenLast4' => $connected ? $a->claudeTokenLast4 : null,
            'connectedAt' => $connected ? $a->claudeConnectedAt?->toIso8601String() : null,
        ];
    }

    /** @return array{url: string} a página do Claude onde o administrador autoriza a conexão */
    public function start(): array
    {
        if (! $this->policy->availableFor(Ctx::tenantId())) {
            throw Errors::rule('CLAUDE_UNAVAILABLE', 'O Orvya IA não está disponível neste escritório.');
        }

        return ['url' => $this->setup->start(Ctx::tenantId())];
    }

    /**
     * O código que a página do Claude mostrou: confere o token com o CLI e o grava para o escritório.
     *
     * @return array<string, mixed> como {@see status()}
     */
    public function finish(string $code): array
    {
        $tenant = Ctx::tenantId();
        $token = $this->setup->submit($tenant, $code);
        try {
            $valid = $this->cli->validateKey($token);
        } catch (OfficeLlmException $e) {
            // No limite de uso do plano, a conta foi aceita: ela responde quando o limite voltar.
            if ($e->kind !== 'LIMIT') {
                throw Errors::upstream('Não foi possível falar com o Claude para confirmar a conexão. Comece de novo.');
            }
            $valid = true;
        }
        if (! $valid) {
            throw Errors::rule('CLAUDE_TOKEN_RECUSADO', 'O Claude não aceitou esta conexão. Comece de novo.');
        }
        $a = CaptainAccount::query()->first() ?? CaptainAccount::query()->create(['tenantId' => $tenant, 'features' => []]);
        $a->update([
            'claudeTokenEnc' => Crypto::encrypt($token),
            'claudeTokenLast4' => substr($token, -4),
            'claudeConnectedAt' => Carbon::now(),
            'claudeRefusedAt' => null,
        ]);
        $this->audit->log(['action' => 'captain.claude.connect', 'entity' => 'CaptainAccount', 'entityId' => $a->id]);

        return $this->status();
    }

    public function cancel(): void
    {
        $this->setup->cancel(Ctx::tenantId());
    }

    /**
     * Desconecta: o escritório volta à credencial da plataforma e aos créditos do plano. O acesso na Anthropic só o dono
     * da conta retira, nas configurações do Claude.
     *
     * @return array<string, mixed> como {@see status()}
     */
    public function disconnect(): array
    {
        $a = CaptainAccount::query()->first();
        if ($a !== null && ($a->claudeTokenEnc !== null || $a->claudeRefusedAt !== null)) {
            $a->update(['claudeTokenEnc' => null, 'claudeTokenLast4' => null, 'claudeConnectedAt' => null, 'claudeRefusedAt' => null]);
            $this->audit->log(['action' => 'captain.claude.disconnect', 'entity' => 'CaptainAccount', 'entityId' => $a->id]);
        }

        return $this->status();
    }

    /**
     * A Anthropic recusou o token deste escritório: ele sai, e a tela pede para conectar de novo. `$a` tem o recusado: se o
     * administrador já conectou outro nesse meio-tempo, o novo fica.
     */
    public function refused(CaptainAccount $a): void
    {
        if (CaptainAccount::admin()->where('id', $a->id)->value('claudeTokenEnc') !== $a->claudeTokenEnc) {
            return;
        }
        $a->update(['claudeTokenEnc' => null, 'claudeTokenLast4' => null, 'claudeConnectedAt' => null, 'claudeRefusedAt' => Carbon::now()]);
        $this->audit->log(['action' => 'captain.claude.refused', 'entity' => 'CaptainAccount', 'entityId' => $a->id]);
    }
}
