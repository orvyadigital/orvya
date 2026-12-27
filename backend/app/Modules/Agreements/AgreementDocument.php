<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Shared\Money;
use App\Core\Shared\Validators;
use App\Core\Support\Phone;
use App\Models\Agreement;
use App\Models\AgreementSettings;
use App\Models\Document;
use App\Models\Membership;
use App\Models\OdsignEnvelope;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Documents\DocumentsService;
use App\Modules\Documents\TemplatesService;
use App\Modules\Odsign\OdsignEnvelopesService;
use App\Modules\Odsign\Schemas as OdsignSchemas;
use Illuminate\Support\Carbon;
use NumberFormatter;

/** O termo do acordo, pelo modelo do escritório, e o envelope de assinatura dele. */
class AgreementDocument
{
    /** Variáveis próprias que o modelo do escritório precisa ter. */
    public const REQUIRED_VARIABLES = ['Valor_Total', 'Qtd_Parcelas', 'Valor_Parcela', 'Primeiro_Vencimento'];

    /** Sem resposta do ODSign, espera este tempo procurando o envelope antes de pedir outro. */
    private const UNCERTAIN_MINUTES = 15;

    public function __construct(private TemplatesService $templates, private DocumentsService $documents, private OdsignEnvelopesService $envelopes) {}

    /** Gera e guarda o termo em PDF, uma vez por acordo. Variável do modelo sem valor impede o envio. */
    public function generate(Agreement $a, AgreementSettings $settings): string
    {
        $file = $this->templates->generate([
            'templateId' => $settings->templateId, 'title' => self::title($a), 'format' => 'PDF', 'contactId' => $a->contactId, 'matterId' => $a->matterId,
            'responsibleId' => self::issuer($a, $settings), 'customValues' => self::values($a),
        ], $a->installments->count() === 1 ? AgreementClause::single(...) : null);
        if ($file['missing'] !== []) {
            throw Errors::rule('AGREEMENT_TEMPLATE_INCOMPLETE', 'O modelo do acordo ficou com campos sem valor: '.implode(', ', array_column($file['missing'], 'label')).'.');
        }
        $links = ['contactId' => $a->contactId, 'matterId' => $a->matterId];

        return $this->documents->storeGenerated($file['buffer'], self::title($a).'.pdf', self::title($a), $links, (string) Ctx::userId(), "agreement:{$a->id}:term")->id;
    }

    /**
     * A pessoa em nome de quem o termo sai. Com uma equipe responsável, vale quem cuida do processo; se não está mais no
     * escritório, um membro da equipe.
     */
    private static function issuer(Agreement $a, AgreementSettings $settings): ?string
    {
        $owner = $settings->responsibleTeamId ? $a->matter->responsibleId : null;
        $active = $owner && Membership::query()->where('userId', $owner)->where('status', 'ACTIVE')->where('isCustomerPortal', false)->exists();

        return $active ? $owner : (AgreementSettingsService::responsibleUsers($settings)[0] ?? null);
    }

    /**
     * Envia o termo para a assinatura do devedor, uma vez. Se o pedido anterior ficou sem resposta, procura o envelope antes
     * de criar outro.
     */
    public function send(Agreement $a): string
    {
        if ($a->envelopeRequestedAt !== null) {
            if ($found = $this->find($a)) {
                return $found;
            }
            if ($a->envelopeRequestedAt->gt(Carbon::now()->subMinutes(self::UNCERTAIN_MINUTES))) {
                throw new AppError(504, 'ODSIGN_TIMEOUT', 'O envio para assinatura ainda não foi confirmado.');
            }
        }
        $a->update(['envelopeRequestedAt' => Carbon::now()]);
        $debtor = $a->contact;
        $parsed = OdsignSchemas::envelope()->safeParse([
            'subject' => self::subject($a), 'message' => 'Confira os valores e as datas antes de assinar.', 'send' => true, 'documents' => ["document:{$a->documentId}"],
            'contactId' => $a->contactId, 'matterId' => $a->matterId, 'autoArchive' => true,
            'recipients' => [['name' => mb_substr($debtor->name, 0, 150), 'type' => 'signer', 'channel' => 'whatsapp', 'phone' => $a->phone, 'authMethods' => ['document'], 'requireTaxId' => true, 'contactId' => $a->contactId]],
        ]);
        if (! $parsed['success']) {
            $a->update(['envelopeRequestedAt' => null]);
            throw Errors::rule('AGREEMENT_ENVELOPE_INVALID', 'O cadastro do devedor não permite o envio para assinatura.');
        }
        try {
            return $this->envelopes->create($parsed['data'], [])['id'];
        } catch (AppError $e) {
            if ($e->errorCode !== 'ODSIGN_TIMEOUT') {
                // Recusado com resposta: nada foi criado lá.
                $a->update(['envelopeRequestedAt' => null]);
            }
            throw $e;
        }
    }

    /** O PDF assinado, guardado pelo próprio envelope nos documentos do escritório. */
    public function signed(Agreement $a): ?string
    {
        $envelope = OdsignEnvelope::query()->findOrFail($a->envelopeId);
        if ($envelope->signedDocumentId === null) {
            // Abrir o envelope confere no ODSign e guarda o arquivo que faltou.
            $this->envelopes->get($envelope->id);
            $envelope->refresh();
        }
        $exists = $envelope->signedDocumentId && Document::query()->where('id', $envelope->signedDocumentId)->whereNull('deletedAt')->exists();

        return $exists ? $envelope->signedDocumentId : null;
    }

    /** Nome do arquivo e do documento, no padrão do escritório: Acordo, número do processo e devedor. */
    public static function title(Agreement $a): string
    {
        return mb_substr(trim('Acordo '.($a->matter->cnjNumber ? Validators::formatCnj($a->matter->cnjNumber).' ' : '').$a->contact->name), 0, 150);
    }

    /** Assunto único por acordo: é por ele que o envelope é achado quando a resposta se perde. */
    private static function subject(Agreement $a): string
    {
        return mb_substr(self::title($a), 0, 80).' (ref. '.strtoupper(substr($a->id, -10)).')';
    }

    /** O envelope de um pedido que ficou sem resposta, se o ODSign chegou a criá-lo. */
    public function find(Agreement $a): ?string
    {
        if ($a->envelopeId !== null || $a->envelopeRequestedAt === null) {
            return $a->envelopeId;
        }
        $this->envelopes->sync();
        $e = OdsignEnvelope::query()->where('subject', self::subject($a))->whereNull('deletedAt')->orderBy('createdAt')->first();
        if ($e && ($e->contactId !== $a->contactId || $e->matterId !== $a->matterId)) {
            $this->envelopes->link($e->id, ['contactId' => $a->contactId, 'matterId' => $a->matterId, 'autoArchive' => true]);
        }

        return $e?->id;
    }

    /**
     * Valores das variáveis próprias do modelo. As por extenso e a lista de vencimentos são opcionais: só entram se o modelo
     * as tiver.
     *
     * @return array<string, string>
     */
    private static function values(Agreement $a): array
    {
        $installments = $a->installments->sortBy('number')->values();
        $amount = static fn (int $cents) => str_replace('R$ ', '', AgreementRules::brl($cents));
        $total = Money::toCents($a->total);
        $each = Money::toCents($installments[0]->value);
        $due = $installments->map(static fn ($p) => AgreementRules::br((string) ActivityUtils::isoOf($p->dueDate)))->all();

        return [
            'WhatsApp' => Phone::format($a->phone), 'Valor_Total' => $amount($total), 'Qtd_Parcelas' => (string) $installments->count(), 'Valor_Parcela' => $amount($each), 'Primeiro_Vencimento' => $due[0],
            'Valor_Total_Extenso' => self::words($total), 'Valor_Parcela_Extenso' => self::words($each), 'Vencimentos' => implode(', ', $due),
        ];
    }

    /** "quinhentos e quarenta reais e dez centavos". */
    public static function words(int $cents): string
    {
        $spell = static fn (int $n) => (string) (new NumberFormatter('pt_BR', NumberFormatter::SPELLOUT))->format($n);
        [$reais, $rest] = [intdiv($cents, 100), $cents % 100];
        $parts = [];
        if ($reais > 0) {
            $parts[] = $spell($reais).($reais % 1_000_000 === 0 ? ' de' : '').($reais === 1 ? ' real' : ' reais');
        }
        if ($rest > 0) {
            $parts[] = $spell($rest).($rest === 1 ? ' centavo' : ' centavos');
        }

        return implode(' e ', $parts);
    }
}
