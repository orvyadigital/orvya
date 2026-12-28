<?php

namespace App\Modules\Atende;

use Illuminate\Support\Facades\Cache;
use stdClass;
use Throwable;

/**
 * As ferramentas do assistente do atendimento (docs/modulos/atendimento.md): as definições para o
 * cadastro de lá e a execução. Cada uma faz só o que a pessoa identificada já pode fazer no app, pelas mesmas rotas. O que
 * muda algo devolve antes a prévia (AtendeStep), e só orvya_confirmar executa.
 */
final class AtendeTools
{
    public const IDENTITY = ['orvya_identificar_pessoa', 'orvya_confirmar_codigo', 'orvya_esquecer_identidade'];

    public const PUBLIC = 'orvya_planos_disponiveis';

    public const CONFIRM = 'orvya_confirmar';

    private const HANDLERS = [
        'orvya_resumo_da_conta' => [AtendeAccount::class, 'summary'],
        'orvya_enviar_link_de_senha' => [AtendeAccount::class, 'passwordLink'],
        'orvya_corrigir_acesso' => [AtendeAccount::class, 'fixAccess'],
        'orvya_atualizar_dados_da_conta' => [AtendeAccount::class, 'updateOffice'],
        'orvya_usuarios' => [AtendeAccount::class, 'users'],
        'orvya_gerenciar_usuario' => [AtendeAccount::class, 'manageUser'],
        'orvya_cobrancas' => [AtendePlan::class, 'invoices'],
        'orvya_segunda_via' => [AtendePlan::class, 'secondCopy'],
        'orvya_conferir_pagamento' => [AtendePlan::class, 'checkPayment'],
        'orvya_alterar_plano' => [AtendePlan::class, 'changePlan'],
        'orvya_desistir_da_mudanca' => [AtendePlan::class, 'dropScheduledChange'],
        'orvya_cancelar_pedido' => [AtendePlan::class, 'dropOrder'],
        'orvya_trocar_forma_de_pagamento' => [AtendePlan::class, 'changePaymentMethod'],
        'orvya_cancelar_plano' => [AtendePlan::class, 'cancel'],
        'orvya_desfazer_cancelamento' => [AtendePlan::class, 'undoCancel'],
    ];

    /** Ações que saem na hora, sem prévia: a mesma chamada, para a mesma mensagem da pessoa, não se repete. */
    private const IMMEDIATE = ['orvya_enviar_link_de_senha', 'orvya_corrigir_acesso', 'orvya_gerenciar_usuario'];

    private const ONCE_SECONDS = 600;

    private const PREVIEW = 'Nada foi feito ainda. Mostre esta prévia à pessoa com os valores e as datas, pergunte se pode fazer e encerre a mensagem. Só depois que ela responder que sim, use orvya_confirmar.';

    public function __construct(private AppAsPerson $app, private AtendePlan $plan) {}

    /** @return list<string> */
    public static function names(): array
    {
        return array_column(self::definitions(), 'name');
    }

    /**
     * Executa uma ferramenta pela pessoa confirmada.
     *
     * @param  array<string, string>  $input
     * @return array{outcome: string, tool: string, person: SupportPerson, result: array<string, mixed>}
     */
    public function run(string $name, string $userId, array $input, string $conversation, string $message): array
    {
        if ($name === self::CONFIRM) {
            return $this->confirm($userId, $conversation, $message);
        }
        $call = new AtendeCall(SupportPerson::find($userId, $input['escritorio'] ?? null), $input, $this->app);
        $once = in_array($name, self::IMMEDIATE, true) ? 'atende:once:'.hash('sha256', (string) json_encode([$conversation, $message, $name, $input])) : null;
        if ($once !== null && ! Cache::add($once, 1, self::ONCE_SECONDS)) {
            throw new SupportToolDenied('Esta mesma ação já foi feita para esta mensagem da pessoa. Não repita: conte a ela o que foi feito.');
        }
        try {
            $result = $this->handle($name, $call);
        } catch (Throwable $e) {
            $this->release($once);
            throw $e;
        }
        if (! $result instanceof AtendeStep) {
            return ['outcome' => 'consulta', 'tool' => $name, 'person' => $call->person, 'result' => $result];
        }
        $this->release($once);
        AtendePreviews::remember($conversation, $message, $call->person, $name, $input, $result);

        return ['outcome' => 'previa', 'tool' => $name, 'person' => $call->person, 'result' => ['feito' => false, 'previa' => $result->preview, 'orientacao' => self::PREVIEW]];
    }

    private function release(?string $once): void
    {
        if ($once !== null) {
            Cache::forget($once);
        }
    }

    /** @return array{outcome: string, tool: string, person: SupportPerson, result: array<string, mixed>} */
    private function confirm(string $userId, string $conversation, string $message): array
    {
        $pending = AtendePreviews::take($conversation, $message, $userId);
        // O escritório é o da prévia, mesmo que a pessoa tenha aberto outro no app nesse meio-tempo.
        $call = new AtendeCall(SupportPerson::find($userId, $pending['tenantId']), $pending['input'], $this->app);
        $step = $this->handle($pending['tool'], $call);
        if (! $step instanceof AtendeStep || ! hash_equals($pending['fingerprint'], $step->fingerprint())) {
            throw new SupportToolDenied('Os dados mudaram depois da prévia, e nada foi feito. Chame a ferramenta da ação de novo e mostre a prévia nova à pessoa.');
        }

        return ['outcome' => 'feito', 'tool' => $pending['tool'], 'person' => $call->person, 'result' => ($step->execute)()];
    }

    /** @return AtendeStep|array<string, mixed> */
    private function handle(string $name, AtendeCall $call): AtendeStep|array
    {
        [$class, $method] = self::HANDLERS[$name];

        return app($class)->{$method}($call);
    }

    /** @return array<string, mixed> */
    public function plans(): array
    {
        return $this->plan->plans();
    }

    /** @return list<array{name: string, title: string, description: string, read_only: bool, parameters: array<string, mixed>}> */
    public static function definitions(): array
    {
        $text = static fn (string $description): array => ['type' => 'string', 'description' => $description];
        $choice = static fn (array $values, string $description): array => ['type' => 'string', 'enum' => $values, 'description' => $description];
        $yes = static fn (string $description): array => ['type' => 'string', 'enum' => ['sim', 'nao'], 'description' => $description];
        $tool = static function (string $name, string $title, string $description, bool $readOnly, array $properties = [], array $required = [], bool $office = true) use ($text): array {
            if ($office) {
                $properties['escritorio'] = $text('Nome do escritório, só se a pessoa participa de mais de um (veja orvya_resumo_da_conta). Em branco, vale o último que ela usou.');
            }

            return ['name' => $name, 'title' => $title, 'description' => $description, 'read_only' => $readOnly,
                'parameters' => ['type' => 'object', 'properties' => $properties === [] ? new stdClass : $properties, 'required' => $required, 'additionalProperties' => false]];
        };
        $anyone = 'Quem pode: a pessoa identificada, com as permissões que ela tem no app.';
        $admin = 'Quem pode: só administrador do escritório.';
        $preview = 'Devolve a prévia; só acontece com orvya_confirmar.';

        return [
            $tool('orvya_identificar_pessoa', 'Identificar a pessoa', 'Manda um código de 6 dígitos ao e-mail que a pessoa usa para entrar no Orvya, para confirmar que a conta é dela. Use quando outra ferramenta responder que a identidade não foi confirmada: peça o e-mail, chame esta ferramenta e depois peça o código que chegou. Nunca peça a senha. Quem pode: qualquer pessoa. Sem prévia.', false, ['email' => $text('E-mail que a pessoa usa para entrar no Orvya.')], ['email'], false),
            $tool('orvya_confirmar_codigo', 'Confirmar o código', 'Confere o código de 6 dígitos que a pessoa recebeu por e-mail. Confirmado, as outras ferramentas passam a agir na conta dela, só nesta conversa, por 12 horas. Quem pode: qualquer pessoa. Sem prévia.', false, ['codigo' => $text('Código de 6 dígitos, como a pessoa escreveu.')], ['codigo'], false),
            $tool('orvya_esquecer_identidade', 'Esquecer a identificação', 'Desliga a conversa da conta confirmada. Use quando a pessoa pede, diz que a conta não é dela ou quer tratar de outra conta. Sem prévia.', false, [], [], false),
            $tool(self::CONFIRM, 'Confirmar a prévia', 'Executa a última prévia mostrada nesta conversa, com os mesmos dados. Use só depois que a pessoa disser claramente que sim, em uma mensagem depois da prévia. A prévia vale 30 minutos e uma vez.', false, [], [], false),

            $tool('orvya_resumo_da_conta', 'Resumo da conta', "Quem é a pessoa, os escritórios e o perfil dela, o plano, a situação e o teste grátis. Para o administrador, também a assinatura, os limites e o uso. Use primeiro em qualquer assunto da conta: acesso, limite, plano, bloqueio ou opção que não aparece. $anyone", true),
            $tool('orvya_enviar_link_de_senha', 'Enviar link para criar nova senha', "Manda ao e-mail de login da própria pessoa o link para criar outra senha, válido por 1 hora. Use quando ela esqueceu a senha. Você nunca vê, define nem informa senhas. $anyone Sem prévia.", false, [], [], false),
            $tool('orvya_corrigir_acesso', 'Corrigir o acesso', "Resolve o acesso da própria pessoa: desbloqueia o login travado por muitas tentativas, libera os e-mails do Orvya que voltaram, reenvia o convite pendente dela ou encerra todas as sessões abertas. $anyone Só encerrar_todas_as_sessoes tem prévia.", false, ['acao' => $choice(['desbloquear_login', 'liberar_emails', 'reenviar_meu_convite', 'encerrar_todas_as_sessoes'], 'O que fazer.')], ['acao'], false),
            $tool('orvya_atualizar_dados_da_conta', 'Atualizar os dados da conta', "Muda o nome, o CPF ou CNPJ, a OAB, o e-mail de contato, o telefone ou o site do escritório. Não muda o e-mail de login de ninguém. Mande só o que muda. $admin $preview", false, ['nome' => $text('Nome do escritório.'), 'documento' => $text('CPF ou CNPJ.'), 'oab' => $text('Registro do escritório na OAB.'), 'email' => $text('E-mail de contato do escritório.'), 'telefone' => $text('Telefone, com o DDD.'), 'site' => $text('Endereço do site.')]),
            $tool('orvya_usuarios', 'Usuários do escritório', "Os usuários, com o id, o perfil, as permissões, a situação, o convite e o último acesso, e quantas vagas o plano tem. $admin", true, ['busca' => $text('Nome ou e-mail (opcional).')]),
            $tool('orvya_gerenciar_usuario', 'Gerenciar um usuário', "Convida alguém para o escritório ou, em um usuário que já existe, reenvia o link do convite, muda o perfil e as permissões, bloqueia, desbloqueia ou exclui. $admin Menos enviar_link, que sai na hora, devolve a prévia; só acontece com orvya_confirmar.", false, [
                'acao' => $choice(AtendeAccount::USER_ACTIONS, 'O que fazer.'), 'usuario_id' => $text('Id do usuário, devolvido por orvya_usuarios. Não precisa em convidar.'),
                'nome' => $text('Nome de quem vai ser convidado.'), 'email' => $text('E-mail de quem vai ser convidado.'), 'perfil' => $choice(array_keys(AtendeAccount::PROFILES), 'Perfil, em convidar e mudar_perfil.'),
                'administrador' => $yes('Administra o escritório, o plano e os usuários.'), 'acessa_financeiro' => $yes('Vê o financeiro.'), 'acessa_honorarios' => $yes('Vê os honorários.'),
            ], ['acao']),

            $tool(self::PUBLIC, 'Planos disponíveis', 'Os planos à venda agora, com o código, os preços mensal e anual, a promoção, os dias de teste grátis, os limites e as funções. Use sempre que perguntarem preço, plano ou limite: nunca informe valores de memória. Quem pode: qualquer pessoa, sem identificar.', true, [], [], false),
            $tool('orvya_cobrancas', 'Cobranças do plano', "As últimas 12 cobranças do plano, com o id, o valor, o vencimento, a situação e o link das que estão em aberto. $admin", true),
            $tool('orvya_segunda_via', 'Segunda via da cobrança', "Pix copia e cola, linha digitável do boleto e link da fatura de uma cobrança em aberto. $admin", true, ['cobranca_id' => $text('Id da cobrança, devolvido por orvya_cobrancas.')], ['cobranca_id']),
            $tool('orvya_conferir_pagamento', 'Conferir um pagamento', "Consulta de novo se uma cobrança foi paga e libera o acesso se o pagamento entrou. Use quando a pessoa diz que pagou e a cobrança continua em aberto. $admin Sem prévia.", false, ['cobranca_id' => $text('Id da cobrança, devolvido por orvya_cobrancas.')], ['cobranca_id']),
            $tool('orvya_alterar_plano', 'Contratar ou mudar de plano', "Contrata o primeiro plano, por Pix ou boleto, ou muda o plano atual. Plano maior vale agora, com cobrança proporcional; plano menor começa no próximo vencimento. No cartão, devolve o link da página onde a própria pessoa digita os dados. $admin $preview", false, [
                'plano' => $text('Código do plano, devolvido por orvya_planos_disponiveis.'), 'cobranca' => $choice(['mensal', 'anual'], 'Mensal ou anual. Em branco, mensal.'),
                'forma_de_pagamento' => $choice(array_keys(AtendePlan::METHODS), 'Só na contratação.'), 'cupom' => $text('Cupom que a própria pessoa informou, só na contratação. Nunca sugira nem invente um.'),
            ], ['plano']),
            $tool('orvya_desistir_da_mudanca', 'Desistir da mudança de plano', "Desiste da mudança de plano marcada para o próximo vencimento. $admin $preview", false),
            $tool('orvya_cancelar_pedido', 'Cancelar o pedido de plano', "Cancela a contratação que ainda aguarda pagamento, com a cobrança dela. $admin $preview", false),
            $tool('orvya_trocar_forma_de_pagamento', 'Trocar a forma de pagamento', "Troca a forma de pagamento da assinatura entre Pix e boleto. Para o cartão, devolve o link da página do app. $admin $preview", false, ['forma_de_pagamento' => $choice(array_keys(AtendePlan::METHODS), 'A nova forma de pagamento.')], ['forma_de_pagamento']),
            $tool('orvya_cancelar_plano', 'Cancelar o plano', "Cancela a renovação do plano: não há novas cobranças, e o acesso segue até o fim do período pago. Não devolve dinheiro. Respeite a decisão, sem insistir. $admin $preview", false, ['motivo' => $text('Motivo, nas palavras da pessoa (opcional, até 100 letras).')]),
            $tool('orvya_desfazer_cancelamento', 'Desfazer o cancelamento', "Desfaz o cancelamento marcado, enquanto o plano ainda vale: a renovação volta com o mesmo valor. $admin $preview", false),
        ];
    }
}
