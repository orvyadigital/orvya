<?php

namespace App\Modules\Captain;

use App\Core\Database\Db;
use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Models\GlobalSetting;
use App\Modules\Captain\Claude\ClaudeConnections;
use Illuminate\Support\Carbon;

/**
 * Configurações do Orvya IA em GlobalSetting (`captain`): a chave de API única do Claude, cifrada, da qual a tela só vê
 * os 4 últimos caracteres. Sem ela, vale `ANTHROPIC_API_KEY` do ambiente (config `orvya.captain.anthropic_key`).
 *
 * Quando a Anthropic recusa a chave, o erro fica guardado aqui ({@see recordFailure()}) e aparece em
 * Super Admin › Orvya IA › Configurações, que é onde alguém pode trocá-la.
 *
 * Também guarda, cifrado, o token da assinatura do Claude (`claude setup-token`) e o escritório que responde por ela
 * (ou todos os escritórios, com {@see ALL_TENANTS}), pelo Claude Code CLI ({@see Office\OfficeLlmCli}). Os termos da
 * Anthropic não permitem atender os clientes por uma assinatura; a opção de todos os escritórios fica a critério de
 * quem administra a plataforma.
 */
class CaptainSettings
{
    public const KEY = 'captain';

    /** Valor de `subTenantId` que faz a assinatura valer para todos os escritórios. */
    public const ALL_TENANTS = '*';

    public function __construct(private SettingsService $settings) {}

    /** @return array<string, mixed> */
    private function raw(): array
    {
        $v = $this->settings->get(self::KEY, []);

        return is_array($v) ? $v : [];
    }

    public function apiKey(): ?string
    {
        $enc = $this->raw()['apiKeyEnc'] ?? null;
        if (is_string($enc) && $enc !== '') {
            return Crypto::decrypt($enc);
        }
        $env = config('orvya.captain.anthropic_key');

        return is_string($env) && $env !== '' ? $env : null;
    }

    public function ready(): bool
    {
        return $this->apiKey() !== null;
    }

    /** Token da assinatura do Claude (`claude setup-token`), usado pelo Claude Code CLI no escritório escolhido ou em todos. */
    public function subscriptionToken(): ?string
    {
        $enc = $this->raw()['subTokenEnc'] ?? null;

        return is_string($enc) && $enc !== '' ? Crypto::decrypt($enc) : null;
    }

    /** O escritório escolhido ou {@see ALL_TENANTS} (todos os escritórios); nulo sem token ou sem escolha. */
    public function subscriptionTenantId(): ?string
    {
        $id = $this->raw()['subTenantId'] ?? null;

        return is_string($id) && $id !== '' && $this->subscriptionToken() !== null ? $id : null;
    }

    /** O escritório responde pela assinatura do Claude (e não pela chave de API)? */
    public function usesSubscription(?string $tenantId): bool
    {
        $scope = $this->subscriptionTenantId();

        return $tenantId !== null && $scope !== null && ($scope === self::ALL_TENANTS || $scope === $tenantId);
    }

    /** O Orvya IA pode responder neste escritório (pela conta do Claude dele, pela assinatura da plataforma ou pela chave de API)? */
    public function readyFor(?string $tenantId): bool
    {
        return $this->usesSubscription($tenantId) || $this->ready() || app(ClaudeConnections::class)->connectedTo($tenantId);
    }

    /** Algum escritório pode ser atendido (a chave de API, a assinatura ligada ou a conta do Claude de um deles)? */
    public function anyReady(): bool
    {
        return $this->ready() || $this->subscriptionTenantId() !== null || app(ClaudeConnections::class)->anyConnected();
    }

    /** @return array<string, mixed> */
    public function view(): array
    {
        $raw = $this->raw();
        $own = is_string($raw['apiKeyEnc'] ?? null) && $raw['apiKeyEnc'] !== '';
        $env = ! $own && is_string(config('orvya.captain.anthropic_key')) && config('orvya.captain.anthropic_key') !== '';
        $scope = $raw['subTenantId'] ?? null;
        $scope = is_string($scope) && $scope !== '' ? $scope : null;
        $all = $scope === self::ALL_TENANTS;

        return [
            'keySource' => $own ? 'settings' : ($env ? 'env' : null),
            'keyLast4' => $own ? ($raw['apiKeyLast4'] ?? null) : null,
            'ready' => $this->ready(),
            'lastError' => $raw['lastError'] ?? null,
            'lastErrorAt' => $raw['lastErrorAt'] ?? null,
            'subscription' => [
                'configured' => is_string($raw['subTokenEnc'] ?? null) && $raw['subTokenEnc'] !== '',
                'tokenLast4' => $raw['subTokenLast4'] ?? null,
                'tenantId' => $all ? null : $scope,
                'allOffices' => $all,
                'lastError' => $raw['subLastError'] ?? null,
                'lastErrorAt' => $raw['subLastErrorAt'] ?? null,
            ],
        ];
    }

    /**
     * @param  array{apiKey?: string|null, removeKey?: bool, subscriptionToken?: string|null, removeSubscription?: bool, subscriptionTenantId?: string|null}  $input
     * @return list<string> campos alterados (para a auditoria, sem valores)
     */
    public function save(array $input, ?string $by): array
    {
        $raw = $this->raw();
        $changed = [];
        if (! empty($input['removeKey'])) {
            unset($raw['apiKeyEnc'], $raw['apiKeyLast4'], $raw['lastError'], $raw['lastErrorAt']);
            $changed[] = 'apiKey';
        } elseif (is_string($input['apiKey'] ?? null) && trim($input['apiKey']) !== '') {
            $key = trim($input['apiKey']);
            $raw['apiKeyEnc'] = Crypto::encrypt($key);
            $raw['apiKeyLast4'] = substr($key, -4);
            unset($raw['lastError'], $raw['lastErrorAt']);
            $changed[] = 'apiKey';
        }
        if (! empty($input['removeSubscription'])) {
            unset($raw['subTokenEnc'], $raw['subTokenLast4'], $raw['subTenantId'], $raw['subLastError'], $raw['subLastErrorAt']);
            $changed[] = 'subscriptionToken';
        } else {
            if (is_string($input['subscriptionToken'] ?? null) && trim($input['subscriptionToken']) !== '') {
                $token = trim($input['subscriptionToken']);
                $raw['subTokenEnc'] = Crypto::encrypt($token);
                $raw['subTokenLast4'] = substr($token, -4);
                unset($raw['subLastError'], $raw['subLastErrorAt']);
                $changed[] = 'subscriptionToken';
            }
            if (array_key_exists('subscriptionTenantId', $input)) {
                $raw['subTenantId'] = $input['subscriptionTenantId'] ?: null;
                $changed[] = 'subscriptionTenantId';
            }
        }
        $this->settings->set(self::KEY, $raw, $by);

        return $changed;
    }

    /**
     * As configurações deste instante, com a linha presa até o fim da transação: a leitura de {@see raw()} pode ser de antes
     * da troca da chave, e regravá-la traria a antiga de volta.
     *
     * @return array<string, mixed>
     */
    private function locked(): array
    {
        GlobalSetting::upsertOne(['key' => self::KEY], ['value' => []], [], 'admin');
        $this->settings->invalidate(self::KEY);

        return $this->raw();
    }

    /**
     * A Anthropic recusou a chave (ou o token da assinatura, com `$subscription`): fica registrado para quem cuida da plataforma.
     * Devolve se é a primeira recusa desde a última resposta (ou troca da chave), que é quando alguém precisa ser avisado.
     * `$used` é a credencial recusada: se outra já entrou no lugar dela, não há o que registrar.
     */
    public function recordFailure(string $message, bool $subscription = false, #[\SensitiveParameter] ?string $used = null): bool
    {
        $p = $subscription ? 'subLastError' : 'lastError';

        return Db::adminTx(function () use ($message, $subscription, $used, $p): bool {
            $raw = $this->locked();
            if ($used !== null && $used !== ($subscription ? $this->subscriptionToken() : $this->apiKey())) {
                return false;
            }
            $first = ! isset($raw[$p]);
            $raw[$p] = mb_substr($message, 0, 500);
            $raw[$p.'At'] = Carbon::now()->toIso8601String();
            $this->settings->set(self::KEY, $raw, null);

            return $first;
        });
    }

    public function clearFailure(bool $subscription = false): void
    {
        $p = $subscription ? 'subLastError' : 'lastError';
        if (! isset($this->raw()[$p])) {
            return;
        }
        Db::adminTx(function () use ($p): void {
            $raw = $this->locked();
            unset($raw[$p], $raw[$p.'At']);
            $this->settings->set(self::KEY, $raw, null);
        });
    }
}
