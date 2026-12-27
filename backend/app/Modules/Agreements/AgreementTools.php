<?php

namespace App\Modules\Agreements;

use App\Core\Errors\AppError;
use App\Core\Support\Phone;
use App\Models\Agreement;
use App\Models\AgreementSettings;
use App\Models\Contact;
use App\Models\Matter;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Odsign\OdsignEnvelopesService;
use Illuminate\Support\Carbon;

/**
 * As ferramentas de acordo que o assistente de WhatsApp chama. Rodam no contexto do escritório da chave (AgreementActor) e só
 * enxergam o devedor confirmado na conversa. O que chega no corpo foi escrito por um modelo que conversa com um desconhecido:
 * serve para escolher, nunca para provar identidade, autorização ou valor.
 */
class AgreementTools
{
    private const RESEND_MINUTES = 15;

    public function __construct(private AgreementMatters $matters, private AgreementProposals $proposals, private AgreementTask $task, private AgreementAuthorizations $authorizations, private OdsignEnvelopesService $envelopes) {}

    /**
     * Nome, título, descrição para o modelo e parâmetros (JSON Schema). `read_only` é o que continua valendo com a chave
     * geral desligada.
     *
     * @return list<array{name: string, title: string, description: string, read_only: bool, parameters: array<string, mixed>}>
     */
    public static function definitions(): array
    {
        $text = static fn (string $description, int $max = 60): array => ['type' => 'string', 'description' => $description, 'maxLength' => $max];
        $tool = static fn (string $name, string $title, string $description, bool $readOnly, array $properties, array $required): array => [
            'name' => $name, 'title' => $title, 'description' => $description, 'read_only' => $readOnly,
            'parameters' => ['type' => 'object', 'properties' => $properties, 'required' => $required, 'additionalProperties' => false],
        ];

        return [
            $tool('fl_consultar_devedor', 'Consultar devedor', 'Confirma quem é a pessoa e mostra os processos em que ela é cobrada, o valor à vista, os acordos e as opções de pagamento prontas. Use antes de qualquer outra ferramenta de acordo. Peça o CPF e, junto, o nome completo ou a data de nascimento. Ofereça só as opções que ela devolver.', true, [
                'cpf' => $text('CPF informado pela pessoa.', 20),
                'nome_completo' => $text('Nome completo, como a pessoa escreveu.', 200),
                'data_nascimento' => $text('Data de nascimento, AAAA-MM-DD.', 10),
            ], ['cpf']),
            $tool('fl_preparar_acordo', 'Preparar acordo', 'Confere uma proposta de acordo e devolve a prévia, com total, parcelas e vencimentos. Não cria nem envia nada. Use as parcelas de uma opção pronta, com os vencimentos no mesmo dia de cada mês. Mostre a prévia inteira e pergunte se a pessoa confirma.', false, [
                'processo_id' => $text('Id do processo, de fl_consultar_devedor.'),
                'parcelas' => self::installmentsSchema(),
                'liberar_bloqueado' => ['type' => 'boolean', 'description' => 'true só se a pessoa quer usar valor bloqueado no processo; nesse caso, a equipe assume.'],
            ], ['processo_id', 'parcelas', 'liberar_bloqueado']),
            $tool('fl_confirmar_acordo', 'Confirmar acordo', 'Gera o termo e manda o link da assinatura pelo WhatsApp. Use só depois que a pessoa responder, em outra mensagem, que confirma a prévia. Chamar de novo com a mesma prévia devolve o mesmo acordo.', false, [
                'previa_id' => $text('Id da prévia, de fl_preparar_acordo.'),
            ], ['previa_id']),
            $tool('fl_situacao_acordo', 'Ver situação do acordo', 'Mostra se o acordo está em preparo, aguardando assinatura, assinado, recusado, expirado ou cancelado, e como estão as parcelas e os boletos. Informe acordo_id ou processo_id.', true, [
                'acordo_id' => $text('Id do acordo.'), 'processo_id' => $text('Id do processo.'),
            ], []),
            $tool('fl_reenviar_assinatura', 'Reenviar link da assinatura', 'Manda de novo o link da assinatura para o mesmo WhatsApp. No máximo uma vez a cada 15 minutos, e só enquanto não foi assinado.', false, [
                'acordo_id' => $text('Id do acordo.'),
            ], ['acordo_id']),
            $tool('fl_boletos', 'Ver boletos do acordo', 'Mostra as parcelas do acordo assinado e o id do PDF único com os boletos. Serve também para a segunda via. Só depois da assinatura.', true, [
                'acordo_id' => $text('Id do acordo.'),
            ], ['acordo_id']),
            $tool('fl_pedir_autorizacao', 'Pedir autorização', 'Pede à equipe um acordo fora das opções prontas. Só abre o pedido: não autoriza nada. Use quando a pessoa quer outra condição ou já descumpriu um acordo. O mesmo pedido não abre outro.', false, [
                'processo_id' => $text('Id do processo, de fl_consultar_devedor.'),
                'parcelas' => self::installmentsSchema(),
                'motivo' => $text('O que a pessoa explicou, em uma ou duas frases.', 500),
            ], ['processo_id', 'parcelas', 'motivo']),
            $tool('fl_registrar_informacao', 'Registrar informação', 'Anota no acordo algo que a pessoa disse, como que já pagou ou que vai atrasar, para a equipe ler. Não muda parcela, valor nem vencimento e não dá baixa.', false, [
                'acordo_id' => $text('Id do acordo.'), 'texto' => $text('O que registrar, em uma ou duas frases.', 500),
            ], ['acordo_id', 'texto']),
        ];
    }

    /**
     * Ferramentas que o próprio atendimento chama na cobrança das parcelas, sem o modelo: ele não as conhece. Só valem para
     * acordo confirmado na mesma conversa.
     *
     * @return list<array{name: string, title: string, description: string, read_only: bool, parameters: array<string, mixed>}>
     */
    public static function systemDefinitions(): array
    {
        $id = ['type' => 'string', 'description' => 'Id do acordo.', 'maxLength' => 60];
        $tool = static fn (string $name, string $title, string $description, bool $readOnly, array $properties): array => [
            'name' => $name, 'title' => $title, 'description' => $description, 'read_only' => $readOnly,
            'parameters' => ['type' => 'object', 'properties' => $properties, 'required' => array_keys($properties), 'additionalProperties' => false],
        ];

        return [
            $tool('fl_acompanhar_acordo', 'Acompanhar acordo', 'Situação do acordo e das parcelas, com o nome do devedor no cadastro, para a cobrança de parcela em atraso.', true, ['acordo_id' => $id]),
            $tool('fl_acordo_inadimplente', 'Abrir execução do acordo', 'Abre a tarefa de execução do acordo com parcela vencida, com o relato das cobranças. Chamar de novo não abre outra.', false, [
                'acordo_id' => $id, 'relato' => ['type' => 'string', 'description' => 'As tentativas de cobrança e as respostas da pessoa.', 'maxLength' => 8000],
            ]),
        ];
    }

    /** @return array<string, mixed> */
    private static function installmentsSchema(): array
    {
        return ['type' => 'array', 'description' => 'As parcelas, na ordem. À vista é uma parcela só.', 'maxItems' => AgreementRules::MAX_AUTHORIZED, 'items' => [
            'type' => 'object', 'required' => ['vencimento', 'valor_centavos'], 'additionalProperties' => false,
            'properties' => [
                'vencimento' => ['type' => 'string', 'description' => 'Vencimento, AAAA-MM-DD.', 'maxLength' => 10],
                'valor_centavos' => ['type' => 'integer', 'description' => 'Valor da parcela em centavos: R$ 180,00 é 18000.'],
            ],
        ]];
    }

    /** @return array<string, mixed>|null */
    public static function definition(string $name): ?array
    {
        return array_find([...self::definitions(), ...self::systemDefinitions()], static fn (array $d) => $d['name'] === $name);
    }

    /**
     * @param  array<string, mixed>  $input  já conferido com a definição da ferramenta
     * @return array<string, mixed>
     */
    public function run(string $name, AgreementSettings $settings, AgreementConversation $conversation, array $input): array
    {
        return match ($name) {
            'fl_consultar_devedor' => $this->consult($settings, $conversation->identify($input['cpf'], $input['nome_completo'] ?? '', $input['data_nascimento'] ?? '')),
            'fl_preparar_acordo' => $this->proposals->preview($settings, $conversation, $input['processo_id'], self::installments($input['parcelas']), $input['liberar_bloqueado']),
            'fl_confirmar_acordo' => $this->proposals->confirm($settings, $conversation, $input['previa_id']),
            'fl_situacao_acordo' => AgreementView::detail($this->agreement($conversation, $input)),
            'fl_reenviar_assinatura' => $this->resend($this->agreement($conversation, $input)),
            'fl_boletos' => $this->slips($this->agreement($conversation, $input)),
            'fl_pedir_autorizacao' => $this->authorizations->request($settings, $conversation, $input['processo_id'], self::installments($input['parcelas']), $input['motivo']),
            'fl_registrar_informacao' => $this->note($this->agreement($conversation, $input), $input['texto']),
            'fl_acompanhar_acordo' => $this->follow($this->ownAgreement($conversation, $input['acordo_id'])),
            'fl_acordo_inadimplente' => $this->defaulted($settings, $this->ownAgreement($conversation, $input['acordo_id']), $input['relato']),
        };
    }

    /** @param list<array<string, mixed>> $input @return list<array{dueDate: string, cents: int}> */
    private static function installments(array $input): array
    {
        return array_map(static fn (array $p) => ['dueDate' => $p['vencimento'], 'cents' => $p['valor_centavos']], $input);
    }

    /**
     * O acordo, se é da pessoa confirmada nesta conversa ou se foi confirmado nesta mesma conversa. Com o processo, o mais
     * recente dele.
     *
     * @param  array<string, mixed>  $input
     */
    private function agreement(AgreementConversation $conversation, array $input): Agreement
    {
        if (! isset($input['acordo_id']) && ! isset($input['processo_id'])) {
            throw new AgreementRefusal(AgreementRefusal::UNAVAILABLE, 'informe acordo_id ou processo_id.');
        }
        $find = static fn () => Agreement::query()->with('installments')
            ->when(isset($input['acordo_id']), static fn ($q) => $q->where('id', $input['acordo_id']))
            ->when(isset($input['processo_id']), static fn ($q) => $q->where('matterId', $input['processo_id']))->orderByDesc('createdAt');

        return $find()->where('conversationId', $conversation->id)->first() ?? $find()->where('contactId', $conversation->debtorId())->first()
            ?? throw new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'não há acordo feito pelo assistente com este id para a pessoa desta conversa.');
    }

    /** O acordo confirmado nesta conversa. A cobrança acontece dias depois, quando a identificação da pessoa já venceu. */
    private function ownAgreement(AgreementConversation $conversation, string $id): Agreement
    {
        return Agreement::query()->with(['installments', 'matter', 'contact'])->where('id', $id)->where('conversationId', $conversation->id)->first()
            ?? throw new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'não há acordo com este id feito nesta conversa.');
    }

    /** @return array<string, mixed> */
    private function follow(Agreement $a): array
    {
        return ['devedor' => $a->contact->name] + AgreementView::detail($a);
    }

    /** @return array<string, mixed> */
    private function defaulted(AgreementSettings $settings, Agreement $a, string $report): array
    {
        if ($a->defaultActivityId === null) {
            $overdue = $a->installments->contains(static fn ($p) => $p->status === 'PENDING' && (string) ActivityUtils::isoOf($p->dueDate) < ActivityUtils::spToday());
            if (! in_array($a->status, ['SIGNED', 'BROKEN'], true) || ! $overdue) {
                throw new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'este acordo não tem parcela vencida em aberto. Situação: '.AgreementView::STATUS[$a->status].'.');
            }
        }
        $created = $this->task->createDefault($a, $settings, $report);

        return ['feito' => true, 'acordo_id' => $a->id, 'tarefa' => $created ? 'criada' : 'já existia'];
    }

    /** @return array<string, mixed> */
    private function slips(Agreement $a): array
    {
        if (in_array($a->status, ['PREPARING', 'AWAITING_SIGNATURE'], true)) {
            throw new AgreementRefusal(AgreementRefusal::UNSIGNED, 'os boletos só saem depois da assinatura do acordo.');
        }
        if (in_array($a->status, ['DECLINED', 'EXPIRED', 'CANCELED'], true)) {
            throw new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'este acordo não tem boletos. Situação: '.AgreementView::STATUS[$a->status].'.');
        }

        return AgreementView::slipsDetail($a);
    }

    /** @return array<string, mixed> */
    private function note(Agreement $a, string $text): array
    {
        if (in_array($a->status, ['DECLINED', 'EXPIRED', 'CANCELED'], true)) {
            throw new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'este acordo não está mais em andamento. Situação: '.AgreementView::STATUS[$a->status].'.');
        }
        if (! $this->task->note($a, $text)) {
            throw new AgreementRefusal(AgreementRefusal::TEAM, 'o limite de anotações de hoje neste acordo acabou.');
        }

        return ['feito' => true, 'acordo_id' => $a->id, 'registrado' => 'nas anotações do acordo, para a equipe ler'];
    }

    /** @return array<string, mixed> */
    private function resend(Agreement $a): array
    {
        if ($a->status === 'PREPARING') {
            throw new AgreementRefusal(AgreementRefusal::UNSIGNED, 'o termo ainda está sendo preparado, e o link chega em instantes.');
        }
        if ($a->status !== 'AWAITING_SIGNATURE') {
            throw new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'não há assinatura à espera neste acordo. Situação: '.AgreementView::STATUS[$a->status].'.');
        }
        $before = $a->lastResentAt;
        $limit = Carbon::now()->subMinutes(self::RESEND_MINUTES);
        // Reserva o reenvio antes de pedir: dois pedidos juntos mandam um link só.
        $reserved = Agreement::query()->where('id', $a->id)->where(static fn ($q) => $q->whereNull('lastResentAt')->orWhere('lastResentAt', '<=', $limit))->update(['lastResentAt' => Carbon::now()]);
        if ($reserved !== 1) {
            throw new AgreementRefusal(AgreementRefusal::UNSIGNED, 'o link foi reenviado há menos de '.self::RESEND_MINUTES.' minutos. Peça para a pessoa conferir o WhatsApp e espere.');
        }
        try {
            $this->envelopes->resend((string) $a->envelopeId);
        } catch (AppError $e) {
            if ($e->status < 500) {
                Agreement::query()->where('id', $a->id)->update(['lastResentAt' => $before]);
            }
            throw $e;
        }

        return ['feito' => true, 'acordo_id' => $a->id, 'link_da_assinatura' => 'reenviado para o WhatsApp com final '.Phone::last4($a->phone)];
    }

    /** @return array<string, mixed> */
    private function consult(AgreementSettings $settings, Contact $debtor): array
    {
        $rules = AgreementRules::of($settings);
        // Processo em segredo ou restrito: diz só que existe assunto com a equipe.
        [$closed, $open] = $this->matters->chargedTo($debtor->id)->partition(static fn (Matter $m) => $m->judicialSecrecy || $m->visibility !== 'PUBLIC');
        if ($open->isEmpty()) {
            throw $closed->isEmpty()
                ? new AgreementRefusal(AgreementRefusal::NOT_FOUND, 'a pessoa foi confirmada, mas não há processo em que ela seja cobrada pelo escritório.')
                : new AgreementRefusal(AgreementRefusal::TEAM, 'o assunto desta pessoa só é tratado pela equipe.');
        }

        return [
            'identidade' => 'confirmada nesta conversa',
            'processos' => $open->map(fn (Matter $m) => $this->matters->view($m, $rules))->values()->all(),
            ...($closed->isEmpty() ? [] : ['outros_assuntos' => 'há outro assunto desta pessoa que só a equipe trata']),
            'valor_bloqueado' => 'o assistente não informa nem negocia valor bloqueado: é com a equipe',
            'orientacao' => 'Ofereça só as opções devolvidas, sem mudar valores. Se a pessoa quiser outra condição, use fl_pedir_autorizacao. Com pode_negociar falso, explique o motivo sem detalhes internos e passe para a equipe.',
        ];
    }
}
