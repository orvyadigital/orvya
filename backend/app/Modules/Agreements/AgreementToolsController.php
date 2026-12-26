<?php

namespace App\Modules\Agreements;

use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Http\Attributes\PublicRoute;
use App\Core\Http\Attributes\SkipCsrf;
use App\Core\Http\Controller;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Models\AgreementSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * `POST /api/atende/ferramentas/fl_*`: ferramentas de acordo do assistente de WhatsApp. A chave é própria, identifica o
 * escritório e está presa a uma caixa de entrada; a das ferramentas `orvya_*` não serve aqui, nem esta serve lá. Recusa por
 * regra responde 200 com `erro` começando pelo código fixo; 5xx só em falha de verdade.
 */
#[PublicRoute]
#[SkipCsrf]
class AgreementToolsController extends Controller
{
    private const CALLS_PER_MINUTE = 240;

    private const ON_ERROR = 'Explique à pessoa com as suas palavras, sem inventar outro motivo nem prometer nada. Se a ferramenta não resolve, passe para a equipe.';

    public function __construct(private AgreementTools $tools, private RateLimitService $rate, private AuditService $audit) {}

    public function call(Request $request, string $name): JsonResponse
    {
        $settings = self::guard($request);
        $definition = AgreementTools::definition($name) ?? throw Errors::notFound('Ferramenta desconhecida.');
        $conversation = null;
        $input = [];
        try {
            $this->rate->hit("agreements:tools:{$settings->tenantId}", self::CALLS_PER_MINUTE, 60);
            $conversation = AgreementConversation::fromRequest($request, $settings->tenantId)
                ?? throw new AgreementRefusal(AgreementRefusal::UNAVAILABLE, 'o atendimento não informou de qual conversa é este pedido.');
            if (! $definition['read_only'] && ! $settings->writesEnabled) {
                throw new AgreementRefusal(AgreementRefusal::UNAVAILABLE, 'os acordos pelo WhatsApp estão desligados no momento. A equipe continua o atendimento.');
            }
            $input = AgreementInput::read(self::rawBody($request), $definition['parameters']);
            $result = AgreementActor::run($settings, fn () => $this->tools->run($name, $settings, $conversation, $input));
            $this->log($settings, $conversation, $name, 'feito', $input, $result);
            $guidance = $result['orientacao'] ?? null;
            unset($result['orientacao']);

            return $this->reply(['ok' => true, 'resultado' => $result] + ($guidance !== null ? ['orientacao' => $guidance] : []));
        } catch (AgreementRefusal $e) {
            return $this->refused($settings, $conversation, $name, $e, $input);
        } catch (AppError $e) {
            if ($e->status < 500) {
                // Regra de outro módulo: o texto dela é para a equipe, e pode citar dado do cadastro.
                Log::warning("Ferramenta de acordo $name recusada: {$e->errorCode}");

                return $this->refused($settings, $conversation, $name, $e->status === 429
                    ? new AgreementRefusal(AgreementRefusal::UNAVAILABLE, 'muitos pedidos ao mesmo tempo. Tente de novo em um minuto.')
                    : new AgreementRefusal(AgreementRefusal::TEAM, 'o cadastro do escritório impediu esta ação, e a equipe precisa ver.'), $input);
            }

            return $this->broken($settings, $conversation, $name, $e, $input);
        } catch (Throwable $e) {
            return $this->broken($settings, $conversation, $name, $e, $input);
        }
    }

    /** O escritório da chave, conferida também a caixa de entrada. Sem chave configurada, ninguém entra. */
    public static function guard(Request $request): AgreementSettings
    {
        $settings = AgreementSettingsService::byKey($request->bearerToken());
        if (! $settings || $settings->technicalUserId === null) {
            throw Errors::unauthenticated('Não autenticado.');
        }
        if ((string) $settings->inboxId === '' || trim((string) $request->header('X-Libredesk-Inbox-Id')) !== $settings->inboxId) {
            throw Errors::forbidden('Esta chave não vale para esta caixa de entrada.');
        }

        return $settings;
    }

    /** @param array<string, mixed> $input */
    private function refused(AgreementSettings $settings, ?AgreementConversation $conversation, string $name, AgreementRefusal $e, array $input): JsonResponse
    {
        $this->log($settings, $conversation, $name, $e->refusal, $input);

        return $this->reply(['ok' => false, 'erro' => $e->answer(), 'orientacao' => self::ON_ERROR]);
    }

    /** @param array<string, mixed> $input */
    private function broken(AgreementSettings $settings, ?AgreementConversation $conversation, string $name, Throwable $e, array $input): JsonResponse
    {
        // Só a classe e o lugar: a mensagem de erro do banco traz os valores do comando, com nome e CPF.
        Log::error('Ferramenta de acordo '.$name.' falhou: '.$e::class.' em '.basename($e->getFile()).':'.$e->getLine());
        $this->log($settings, $conversation, $name, 'falha', $input);

        return $this->reply(['ok' => false, 'erro' => AgreementRefusal::UNAVAILABLE.': o Orvya não concluiu o pedido por uma falha interna.', 'orientacao' => 'Consulte a situação antes de tentar de novo, porque parte pode ter sido feita. Se continuar, passe para a equipe.'], 500);
    }

    /**
     * Auditoria de cada chamada: ferramenta, conversa, mensagem, processo, acordo e resultado. CPF, nome, telefone, valores e
     * textos não são gravados.
     *
     * @param  array<string, mixed>  $input
     * @param  array<string, mixed>  $result
     */
    private function log(AgreementSettings $settings, ?AgreementConversation $conversation, string $name, string $outcome, array $input, array $result = []): void
    {
        $id = static fn (string $key): ?string => is_string($v = $input[$key] ?? $result[$key] ?? null) && preg_match('/^[A-Za-z0-9_-]{1,120}$/D', $v) ? $v : null;
        try {
            AgreementActor::run($settings, fn () => $this->audit->log([
                'action' => 'agreement.tool', 'entity' => $id('acordo_id') ? 'Agreement' : ($id('processo_id') ? 'Matter' : null), 'entityId' => $id('acordo_id') ?? $id('processo_id'),
                'after' => ['ferramenta' => $name, 'resultado' => $outcome, 'conversa' => $conversation?->id, 'mensagem' => $conversation?->message, 'processo' => $id('processo_id'), 'acordo' => $id('acordo_id'), 'dados_informados' => array_keys($input)],
                'source' => 'SYSTEM',
            ]));
        } catch (Throwable $e) {
            // A ação já aconteceu: a falha do registro não pode virar "não concluiu" e levar a uma segunda tentativa.
            Log::error('Auditoria da ferramenta de acordo não gravada: '.$e::class);
        }
    }

    /** @param array<string, mixed> $data */
    private function reply(array $data, int $status = 200): JsonResponse
    {
        return new JsonResponse($data, $status, ['Cache-Control' => 'no-store, private'], self::JSON_FLAGS);
    }
}
