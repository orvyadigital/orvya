<?php

namespace App\Modules\Agreements;

use App\Core\Database\Db;
use App\Core\Jobs\JobsService;
use App\Core\Shared\Money;
use App\Core\Shared\Validators;
use App\Core\Support\Crypto;
use App\Core\Support\Phone;
use App\Models\Agreement;
use App\Models\AgreementAuthorization;
use App\Models\AgreementInstallment;
use App\Models\AgreementSettings;
use App\Models\Contact;
use App\Models\Matter;
use App\Modules\Activities\ActivityUtils;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Ramsey\Uuid\Uuid;

/**
 * Prévia e confirmação do acordo. A prévia não cria nada e vale por 30 minutos; a confirmação só vale numa mensagem nova da
 * pessoa, na mesma conversa, e confere tudo de novo. A mesma prévia nunca vira dois acordos.
 */
class AgreementProposals
{
    private const TTL_SECONDS = 1800;

    /** Uma confirmação mais rápida que isto é de uma mensagem que a pessoa mandou antes de ler a prévia. */
    public const MIN_SECONDS = 8;

    public function __construct(private AgreementMatters $matters, private JobsService $jobs) {}

    /**
     * @param  list<array{dueDate: string, cents: int}>  $installments
     * @return array<string, mixed>
     */
    public function preview(AgreementSettings $settings, AgreementConversation $conversation, string $matterId, array $installments, bool $releaseBlocked): array
    {
        if ($conversation->message === '') {
            throw new AgreementRefusal(AgreementRefusal::UNAVAILABLE, 'o atendimento não informou a mensagem da pessoa.');
        }
        $debtorId = $conversation->debtorId();
        $matter = $this->matters->forDebtor($matterId, $debtorId);
        if ($releaseBlocked) {
            throw new AgreementRefusal(AgreementRefusal::TEAM, 'acordo com liberação de valor bloqueado é feito pela equipe.');
        }
        self::assertReady($settings);
        $this->check($settings, $matter, $installments);
        $phone = self::signingPhone(Contact::query()->findOrFail($debtorId), $conversation);
        $id = Crypto::token(18);
        Cache::put(self::key($settings->tenantId, $id), [
            'matterId' => $matter->id, 'contactId' => $debtorId, 'conversation' => $conversation->id, 'message' => $conversation->message, 'installments' => $installments, 'at' => Carbon::now()->getTimestamp(),
        ], self::TTL_SECONDS);

        return [
            'feito' => false, 'previa_id' => $id, 'processo_id' => $matter->id, 'processo' => $matter->cnjNumber ? Validators::formatCnj($matter->cnjNumber) : null,
            'total' => AgreementRules::brl(array_sum(array_column($installments, 'cents'))),
            'quantidade_de_parcelas' => count($installments), 'parcelas' => AgreementView::proposal($installments),
            'link_da_assinatura' => 'vai para o WhatsApp com final '.Phone::last4($phone), 'para_assinar' => 'CPF e foto do documento oficial, frente e verso',
            'orientacao' => 'Mostre à pessoa o total, as parcelas e os vencimentos e pergunte se confirma. Encerre a mensagem: fl_confirmar_acordo só vale na resposta dela.',
        ];
    }

    /** @return array<string, mixed> */
    public function confirm(AgreementSettings $settings, AgreementConversation $conversation, string $previewId): array
    {
        $debtorId = $conversation->debtorId();
        $done = $this->confirmed($previewId, $debtorId, $conversation);
        if ($done) {
            return $this->answer($done);
        }
        $preview = Cache::get(self::key($settings->tenantId, $previewId));
        if (! is_array($preview) || $preview['conversation'] !== $conversation->id || $preview['contactId'] !== $debtorId) {
            throw new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'não há prévia com este id nesta conversa, ou ela venceu. Use fl_preparar_acordo de novo.');
        }
        if ($conversation->message === '' || $conversation->message === $preview['message'] || Carbon::now()->getTimestamp() - $preview['at'] < self::MIN_SECONDS) {
            throw new AgreementRefusal(AgreementRefusal::WAITING_ANSWER, 'a pessoa ainda não respondeu à prévia. Mostre os valores, pergunte se confirma e espere a resposta.');
        }
        self::assertReady($settings);
        $agreement = Db::tx(function () use ($settings, $conversation, $previewId, $preview, $debtorId) {
            // Um acordo por vez em cada processo: a segunda confirmação espera a primeira e encontra o que ela criou.
            Db::app()->select('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ["agreement:{$preview['matterId']}"]);
            $existing = $this->confirmed($previewId, $debtorId, $conversation);
            if ($existing) {
                return $existing;
            }
            $matter = $this->matters->forDebtor($preview['matterId'], $debtorId);
            $authorization = $this->check($settings, $matter, $preview['installments']);
            $agreement = Agreement::query()->create([
                'matterId' => $matter->id, 'contactId' => $debtorId, 'status' => 'PREPARING', 'previewId' => $previewId, 'conversationId' => $conversation->id,
                'previewMessageId' => $preview['message'], 'confirmMessageId' => $conversation->message, 'authorizationId' => $authorization?->id,
                'total' => Money::fromCents(array_sum(array_column($preview['installments'], 'cents'))), 'phone' => self::signingPhone(Contact::query()->findOrFail($debtorId), $conversation),
            ]);
            foreach ($preview['installments'] as $i => $p) {
                AgreementInstallment::query()->create([
                    'agreementId' => $agreement->id, 'number' => $i + 1, 'dueDate' => ActivityUtils::pureDate($p['dueDate']), 'value' => Money::fromCents($p['cents']),
                    'chargeRef' => self::chargeRef($agreement->id, $i + 1),
                ]);
            }
            $authorization?->update(['status' => 'USED', 'usedAt' => Carbon::now()]);

            return $agreement;
        });
        $this->jobs->enqueue(AgreementSteps::JOB, ['id' => $agreement->id]);

        return $this->answer($agreement);
    }

    /** Sem estes cadastros, o acordo pararia no meio: recusa antes de prometer qualquer coisa. */
    public static function assertReady(AgreementSettings $settings): void
    {
        if (AgreementSettingsService::pending($settings) !== []) {
            throw new AgreementRefusal(AgreementRefusal::UNAVAILABLE, 'a configuração dos acordos está incompleta. A equipe continua o atendimento.');
        }
    }

    /**
     * Confere a proposta com as regras de agora. Devolve a autorização que ela gasta, quando depende de uma.
     *
     * @param  list<array{dueDate: string, cents: int}>  $installments
     */
    private function check(AgreementSettings $settings, Matter $matter, array $installments): ?AgreementAuthorization
    {
        $this->matters->assertNegotiable($matter);
        if ($this->matters->inProgress($matter->id)) {
            throw new AgreementRefusal(AgreementRefusal::IN_PROGRESS, 'já existe acordo em andamento neste processo.');
        }
        $rules = AgreementRules::of($settings);
        $rules->assertWritable($installments);
        $violations = $rules->violations($installments, $this->matters->cashValue($matter)['cents'] ?? null);
        $breached = $this->matters->breached($matter->id);
        if ($violations === [] && ! $breached) {
            return null;
        }
        // A autorização vale para estas parcelas exatas, neste processo, dentro do prazo.
        $authorization = array_find($this->matters->authorizations($matter->id), static fn (AgreementAuthorization $a) => self::same((array) $a->granted, $installments));
        if ($authorization) {
            return $authorization;
        }
        throw $violations !== []
            ? new AgreementRefusal(AgreementRefusal::LIMITS, implode('; ', $violations).'. Ofereça as opções prontas ou use fl_pedir_autorizacao.')
            : new AgreementRefusal(AgreementRefusal::AUTHORIZATION, 'já houve acordo não cumprido neste processo. Use fl_pedir_autorizacao e espere a equipe decidir.');
    }

    /** @param array<int, mixed> $granted @param list<array{dueDate: string, cents: int}> $installments */
    private static function same(array $granted, array $installments): bool
    {
        $plain = static fn (array $list) => array_map(static fn ($p) => [(string) ($p['dueDate'] ?? ''), (int) ($p['cents'] ?? 0)], array_values($list));

        return $plain($granted) === $plain($installments);
    }

    /**
     * Celular que recebe o link: o do cadastro ou, se não houver nenhum, o da conversa, informado pelo servidor do
     * atendimento. O telefone escrito pela pessoa não serve.
     */
    private static function signingPhone(Contact $debtor, AgreementConversation $conversation): string
    {
        $mobile = static function (string $phone): ?string {
            $digits = Phone::digits($phone);
            $digits = strlen($digits) === 10 && $digits[2] >= '6' ? substr($digits, 0, 2).'9'.substr($digits, 2) : $digits;

            return Phone::isMobile($digits) ? $digits : null;
        };
        $registered = array_values(array_filter(array_map($mobile, AgreementConversation::phonesOf($debtor))));
        $current = array_find($registered, static fn (string $p) => AgreementConversation::samePhone($conversation->phone, "55$p"));

        return $current ?? $registered[0] ?? $mobile($conversation->phone)
            ?? throw new AgreementRefusal(AgreementRefusal::TEAM, 'não há celular confirmado para mandar o link da assinatura.');
    }

    private function confirmed(string $previewId, string $debtorId, AgreementConversation $conversation): ?Agreement
    {
        return Agreement::query()->where('previewId', $previewId)->where('contactId', $debtorId)->where('conversationId', $conversation->id)->first();
    }

    /** @return array<string, mixed> */
    private function answer(Agreement $agreement): array
    {
        return [
            'feito' => true, ...AgreementView::detail($agreement->load('installments')),
            'orientacao' => 'O termo está sendo preparado, e o link da assinatura chega em instantes pelo WhatsApp. Avise que a pessoa vai precisar do CPF e de foto do documento, frente e verso. Use fl_situacao_acordo para acompanhar.',
        ];
    }

    /** Chave de idempotência da cobrança: sempre a mesma para o acordo e a parcela. */
    private static function chargeRef(string $agreementId, int $number): string
    {
        return Uuid::uuid5(Uuid::NAMESPACE_URL, "orvya:agreement:$agreementId:$number")->toString();
    }

    private static function key(string $tenantId, string $previewId): string
    {
        return 'agreements:preview:'.hash('sha256', "$tenantId:$previewId");
    }
}
