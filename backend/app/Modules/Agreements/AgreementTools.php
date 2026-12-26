<?php

namespace App\Modules\Agreements;

use App\Models\AgreementSettings;
use App\Models\Contact;
use App\Models\Matter;

/**
 * As ferramentas de acordo que o assistente de WhatsApp chama. Rodam no contexto do escritório da chave (AgreementActor) e só
 * enxergam o devedor confirmado na conversa. O que chega no corpo foi escrito por um modelo que conversa com um desconhecido:
 * serve para escolher, nunca para provar identidade, autorização ou valor.
 */
class AgreementTools
{
    public function __construct(private AgreementMatters $matters) {}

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
        ];
    }

    /** @return array<string, mixed>|null */
    public static function definition(string $name): ?array
    {
        return array_find(self::definitions(), static fn (array $d) => $d['name'] === $name);
    }

    /**
     * @param  array<string, mixed>  $input  já conferido com a definição da ferramenta
     * @return array<string, mixed>
     */
    public function run(string $name, AgreementSettings $settings, AgreementConversation $conversation, array $input): array
    {
        return match ($name) {
            'fl_consultar_devedor' => $this->consult($settings, $conversation->identify($input['cpf'], $input['nome_completo'] ?? '', $input['data_nascimento'] ?? '')),
        };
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
