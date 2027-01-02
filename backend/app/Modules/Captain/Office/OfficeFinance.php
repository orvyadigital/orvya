<?php

namespace App\Modules\Captain\Office;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\AppError;
use App\Core\Http\Controller;
use App\Core\Services\FeatureAccess;
use App\Core\Support\Js;
use App\Models\CostCenter;
use App\Models\FinancialAccount;
use App\Models\FinancialCategory;
use App\Models\FinancialEntry;
use App\Modules\Financial\EntriesService;
use App\Modules\Financial\FinancialSettingsService;
use App\Modules\Financial\Schemas;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * Os lançamentos do financeiro no Orvya IA: achar, criar, alterar, dar baixa, desfazer a baixa e excluir. As cobranças
 * por boleto, Pix e cartão ficam em {@see OfficeCharges}.
 *
 * Só para quem tem o Financeiro. Como em {@see OfficeWrites}, `prepare` confere e monta o cartão e `apply` grava depois do
 * OK da pessoa, pelo mesmo serviço da tela. Lançamento de processo em segredo de justiça fica de fora.
 */
final class OfficeFinance
{
    use OfficeToolkit;

    public const READ_TOOLS = ['buscar_lancamentos', 'cadastros_financeiros'];

    public const WRITE_TOOLS = ['criar_lancamento', 'editar_lancamento', 'mudar_situacao_lancamento', 'excluir_lancamento'];

    public const READ_LABELS = ['buscar_lancamentos' => 'Buscando lançamentos', 'cadastros_financeiros' => 'Vendo contas e categorias'];

    public const WRITE_LABELS = [
        'criar_lancamento' => 'Preparando o lançamento', 'editar_lancamento' => 'Preparando a alteração', 'mudar_situacao_lancamento' => 'Preparando a baixa', 'excluir_lancamento' => 'Preparando a exclusão',
    ];

    private const KINDS = ['avulso' => 'STANDALONE', 'adiantamento' => 'ADVANCE', 'honorarios' => 'HONORARY', 'despesa_do_cliente' => 'CLIENT_EXPENSE'];

    private const KIND_NAMES = ['STANDALONE' => 'Avulso', 'ADVANCE' => 'Adiantamento', 'HONORARY' => 'Honorários', 'CLIENT_EXPENSE' => 'Despesa do cliente'];

    private const SCOPE = 'Num lançamento que se repete: este (padrão) ou este_e_proximos';

    private const LINK = '/app/financial/entries?entry=';

    private const PAGE = 30;

    /**
     * O que os cartões desta resposta já alteraram em cada lançamento: mudar o valor e dar baixa no mesmo pedido vale.
     *
     * @var array<string, array<string, mixed>>
     */
    private array $own = [];

    public function __construct(private EntriesService $entries, private FinancialSettingsService $settings) {}

    public static function available(): bool
    {
        return (bool) Ctx::member()?->canAccessFinancial && FeatureAccess::enabled('financial', Ctx::tenantId());
    }

    public static function handlesRead(string $name): bool
    {
        return in_array($name, self::READ_TOOLS, true);
    }

    public static function handlesWrite(string $name): bool
    {
        return in_array($name, self::WRITE_TOOLS, true);
    }

    // ================================================================ definições

    /** @return list<array{name: string, description: string, schema: array<string, mixed>}> */
    public function readTools(): array
    {
        if (! self::available()) {
            return [];
        }

        return [
            ['name' => 'buscar_lancamentos', 'description' => 'Lançamentos do financeiro (a receber e a pagar) por texto, contato, processo, tipo, situação e período do vencimento. Devolve o total e até '.self::PAGE.', do vencimento mais próximo ao mais distante.', 'schema' => self::obj([
                'termo' => self::s('Descrição ou número do documento'), 'contatoId' => self::s(), 'processoId' => self::s(), 'tipo' => self::choice(['receber', 'pagar']),
                'situacao' => self::choice(['em_aberto', 'vencidos', 'baixados']), 'de' => self::s('AAAA-MM-DD'), 'ate' => self::s('AAAA-MM-DD'),
            ])],
            ['name' => 'cadastros_financeiros', 'description' => 'As contas, as categorias e os centros de custo ativos, para usar pelo nome nos lançamentos.', 'schema' => self::obj([])],
        ];
    }

    /** @return list<array{name: string, description: string, schema: array<string, mixed>}> */
    public function writeTools(): array
    {
        if (! self::available()) {
            return [];
        }
        $scope = self::choice(['este', 'este_e_proximos'], self::SCOPE);
        $fields = [
            'descricao' => self::s(), 'valor' => self::s('Em reais, como 1500.50'), 'vencimento' => self::s('AAAA-MM-DD'), 'contatoId' => self::s('De quem se recebe ou a quem se paga'),
            'categoria' => self::s('Nome (cadastros_financeiros)'), 'conta' => self::s('Nome (cadastros_financeiros)'), 'centroDeCusto' => self::s('Nome'), 'processoId' => self::s(), 'numeroDocumento' => self::s(),
            'natureza' => self::choice(array_keys(self::KINDS), 'A receber: avulso, adiantamento ou honorarios. A pagar: avulso ou despesa_do_cliente'),
        ];

        return [
            ['name' => 'criar_lancamento', 'description' => 'Cria um lançamento a receber ou a pagar. Sem conta, usa a padrão do escritório; a categoria vai pelo nome. Para cobrar o cliente por boleto, Pix ou cartão, use as ferramentas de cobrança, quando houver.'.self::CONFIRM, 'schema' => self::obj([
                'tipo' => self::choice(['receber', 'pagar']), ...$fields, 'baixadoEm' => self::s('AAAA-MM-DD, se já foi recebido ou pago'), 'repetirTodoMes' => self::flag(),
            ], ['tipo', 'descricao', 'valor', 'vencimento', 'contatoId'])],
            ['name' => 'editar_lancamento', 'description' => 'Altera um lançamento pelo id (buscar_lancamentos): mande só o que muda. processoId, centroDeCusto e numeroDocumento aceitam "nenhum". Para dar baixa, use mudar_situacao_lancamento.'.self::CONFIRM, 'schema' => self::obj(['id' => self::s(), ...$fields, 'alcance' => $scope], ['id'])],
            ['name' => 'mudar_situacao_lancamento', 'description' => 'Dá baixa num lançamento (recebido ou pago), com a data e a conta, ou desfaz a baixa.'.self::CONFIRM, 'schema' => self::obj([
                'id' => self::s(), 'situacao' => self::choice(['baixado', 'em_aberto']), 'data' => self::s('AAAA-MM-DD; padrão: hoje'), 'conta' => self::s('Nome; padrão: a do lançamento'),
            ], ['id', 'situacao'])],
            ['name' => 'excluir_lancamento', 'description' => 'Exclui um lançamento pelo id. Não volta.'.self::CONFIRM, 'schema' => self::obj(['id' => self::s(), 'alcance' => $scope], ['id'])],
        ];
    }

    // ================================================================ leitura

    /** @param array<string, mixed> $in @return array<string, mixed> */
    public function read(string $name, array $in): array
    {
        if (! self::available()) {
            return ['erro' => 'Esta pessoa não tem acesso ao financeiro.'];
        }
        try {
            return match ($name) {
                'buscar_lancamentos' => $this->search($in),
                'cadastros_financeiros' => ['contas' => array_values(self::accounts()), 'categorias' => array_values(self::categories()), 'centrosDeCusto' => array_values(self::costCenters())],
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function search(array $in): array
    {
        $q = FinancialEntry::query()->whereNull('deletedAt')->whereNull('transferId')->where(OfficeSecrecy::openEntries());
        $term = mb_substr(self::str($in, 'termo'), 0, 100);
        if ($term !== '') {
            $like = '%'.Db::likeEscape($term).'%';
            $q->where(static fn ($w) => $w->whereRaw(Db::textLike('description'), [$like])->orWhereRaw(Db::textLike('documentNumber'), [$like]));
        }
        if (self::str($in, 'contatoId') !== '') {
            $q->where('counterpartId', self::str($in, 'contatoId'));
        }
        if (self::str($in, 'processoId') !== '') {
            $q->where('matterId', self::matterFor(self::str($in, 'processoId'))->id);
        }
        if (in_array(self::str($in, 'tipo'), ['receber', 'pagar'], true)) {
            $q->where('direction', self::str($in, 'tipo') === 'receber' ? 'IN' : 'OUT');
        }
        match (self::str($in, 'situacao')) {
            'em_aberto' => $q->where('settled', false),
            'vencidos' => $q->where('settled', false)->where('dueDate', '<', self::today()),
            'baixados' => $q->where('settled', true),
            default => null,
        };
        foreach (['de' => '>=', 'ate' => '<='] as $arg => $op) {
            if (self::str($in, $arg) !== '') {
                $q->where('dueDate', $op, self::date(self::str($in, $arg), 'Período'));
            }
        }
        $total = (clone $q)->count();
        $rows = $q->with(EntriesService::ENTRY_INCLUDE)->orderBy('dueDate')->orderBy('id')->limit(self::PAGE)->get();

        return [
            'total' => $total,
            'lancamentos' => $rows->map(static fn (FinancialEntry $e) => array_filter([
                'id' => $e->id, 'tipo' => $e->direction === 'IN' ? 'receber' : 'pagar', 'natureza' => self::KIND_NAMES[$e->kind] ?? null, 'descricao' => $e->description, 'valor' => self::reais($e->value),
                'vencimento' => OfficeContext::day($e->dueDate), 'situacao' => self::status($e), 'contato' => $e->counterpart?->name, 'categoria' => $e->category?->name, 'conta' => $e->account?->name,
                'centroDeCusto' => $e->costCenter?->name, 'processo' => self::matterName($e->matterId), 'documento' => $e->documentNumber, 'repete' => Js::truthy($e->recurrenceGroupId) ? 'todo mês' : null,
                'deFatura' => Js::truthy($e->billId) ?: null,
            ], static fn ($v) => $v !== null && $v !== ''))->all(),
            ...($total > self::PAGE ? ['aviso' => 'Mostrados os '.self::PAGE.' primeiros: refine por período, contato ou situação para ver os outros.'] : []),
        ];
    }

    // ================================================================ alterações

    /**
     * Confere o pedido e monta o cartão de confirmação, sem gravar nada.
     *
     * @param  array<string, mixed>  $in
     * @return array<string, mixed>
     */
    public function prepare(string $name, array $in): array
    {
        if (! self::available()) {
            return ['erro' => 'Esta pessoa não tem acesso ao financeiro.'];
        }
        try {
            return match ($name) {
                'criar_lancamento' => $this->prepareCreate($in),
                'editar_lancamento' => $this->prepareEdit($in),
                'mudar_situacao_lancamento' => $this->prepareSettle($in),
                'excluir_lancamento' => $this->prepareRemoval($in),
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    /**
     * Grava o que a pessoa confirmou.
     *
     * @param  array<string, mixed>  $input  o `input` de `prepare`
     * @return array<string, mixed>
     */
    public function apply(string $name, array $input): array
    {
        if (! self::available()) {
            return ['erro' => 'Esta pessoa não tem acesso ao financeiro.'];
        }
        try {
            return match ($name) {
                'criar_lancamento' => $this->applyCreate($input),
                'editar_lancamento' => $this->applyEdit($input),
                'mudar_situacao_lancamento' => $this->applySettle($input),
                'excluir_lancamento' => $this->applyRemoval($input),
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareCreate(array $in): array
    {
        $direction = ['receber' => 'IN', 'pagar' => 'OUT'][self::str($in, 'tipo')] ?? throw self::no('Informe em tipo: receber ou pagar.');
        $contact = self::contactFor(self::str($in, 'contatoId'));
        $matter = self::str($in, 'processoId') !== '' ? self::matterFor(self::str($in, 'processoId')) : null;
        $due = self::date(self::str($in, 'vencimento'), 'Vencimento');
        $settled = self::str($in, 'baixadoEm') !== '' ? self::date(self::str($in, 'baixadoEm'), 'Data da baixa') : null;
        $accountId = self::str($in, 'conta') !== '' ? self::pick(self::str($in, 'conta'), self::accounts(), 'A conta') : $this->settings->defaultAccount();
        $categoryId = self::str($in, 'categoria') !== '' ? self::pick(self::str($in, 'categoria'), self::categories(), 'A categoria') : $this->defaultCategory();
        $centerId = self::str($in, 'centroDeCusto') !== '' ? self::pick(self::str($in, 'centroDeCusto'), self::costCenters(), 'O centro de custo') : null;
        $monthly = ($in['repetirTodoMes'] ?? false) === true;
        $input = Controller::validated(Schemas::entrySchema(), [
            'direction' => $direction, 'kind' => self::kind($in, $direction) ?? 'STANDALONE', 'settled' => $settled !== null, 'dueDate' => $due, 'settledAt' => $settled, 'counterpartId' => $contact->id,
            'description' => self::str($in, 'descricao'), 'value' => self::amount(self::str($in, 'valor')), 'documentNumber' => self::str($in, 'numeroDocumento') ?: null, 'categoryId' => $categoryId,
            'costCenterId' => $centerId, 'accountId' => $accountId, 'matterId' => $matter?->id, 'recurringMonthly' => $monthly,
        ]);
        $this->entries->assertRefs($input);

        return [
            'card' => [
                'title' => $direction === 'IN' ? 'Criar lançamento a receber' : 'Criar lançamento a pagar', 'item' => $input['description'],
                'changes' => self::rows([
                    ['Valor', null, self::reais($input['value'])], ['Vencimento', null, self::br($due)], [$direction === 'IN' ? 'Receber de' : 'Pagar a', null, $contact->name],
                    ['Natureza', null, $input['kind'] !== 'STANDALONE' ? self::KIND_NAMES[$input['kind']] : null], ['Situação', null, $settled !== null ? 'Baixado em '.self::br($settled) : 'Em aberto'],
                    ['Categoria', null, self::categories()[$categoryId] ?? null], ['Conta', null, self::accounts()[$accountId] ?? null], ['Centro de custo', null, $centerId !== null ? self::costCenters()[$centerId] : null],
                    ['Processo', null, $matter?->title], ['Documento', null, $input['documentNumber']], ['Repetição', null, $monthly ? 'Todo mês' : null],
                ]),
            ],
            'input' => $input,
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyCreate(array $input): array
    {
        $b = Controller::validated(Schemas::entrySchema(), $input);
        if (Js::truthy($b['matterId'])) {
            self::matterFor((string) $b['matterId']);
        }
        $e = $this->entries->create($b);

        return ['ok' => 'Lançamento criado.', 'id' => $e['id'], 'titulo' => $e['description'], 'link' => self::LINK.$e['id']];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareEdit(array $in): array
    {
        $e = $this->entry(self::str($in, 'id'));
        $patch = [];
        $rows = [];
        $set = static function (string $field, string $label, ?string $before, mixed $value, ?string $after) use (&$patch, &$rows): void {
            $patch[$field] = $value;
            $rows[] = [$label, $before, $after];
        };
        if (self::str($in, 'descricao') !== '' && self::str($in, 'descricao') !== $e->description) {
            $set('description', 'Descrição', $e->description, self::str($in, 'descricao'), self::str($in, 'descricao'));
        }
        if (self::str($in, 'valor') !== '' && self::amount(self::str($in, 'valor')) !== (string) $e->value) {
            $value = self::amount(self::str($in, 'valor'));
            $set('value', 'Valor', self::reais($e->value), $value, self::reais($value));
        }
        if (self::str($in, 'vencimento') !== '') {
            $due = self::date(self::str($in, 'vencimento'), 'Vencimento');
            if ($due !== $e->dueDate->format('Y-m-d')) {
                $set('dueDate', 'Vencimento', OfficeContext::day($e->dueDate), $due, self::br($due));
            }
        }
        if (self::str($in, 'contatoId') !== '' && self::str($in, 'contatoId') !== $e->counterpartId) {
            $contact = self::contactFor(self::str($in, 'contatoId'));
            $set('counterpartId', 'Contato', self::contactName($e->counterpartId), $contact->id, $contact->name);
        }
        $kind = self::kind($in, (string) $e->direction);
        if ($kind !== null && $kind !== $e->kind) {
            $set('kind', 'Natureza', self::KIND_NAMES[$e->kind] ?? null, $kind, self::KIND_NAMES[$kind]);
        }
        foreach (['categoria' => ['categoryId', 'Categoria', 'A categoria', self::categories(...)], 'conta' => ['accountId', 'Conta', 'A conta', self::accounts(...)]] as $arg => [$field, $label, $what, $all]) {
            if (self::str($in, $arg) !== '') {
                $id = self::pick(self::str($in, $arg), $all(), $what);
                if ($id !== $e->{$field}) {
                    $set($field, $label, $field === 'categoryId' ? $e->category?->name : $e->account?->name, $id, $all()[$id]);
                }
            }
        }
        if (self::str($in, 'centroDeCusto') !== '') {
            $id = self::none(self::str($in, 'centroDeCusto')) ? null : self::pick(self::str($in, 'centroDeCusto'), self::costCenters(), 'O centro de custo');
            if ($id !== $e->costCenterId) {
                $set('costCenterId', 'Centro de custo', $e->costCenter?->name, $id, $id !== null ? self::costCenters()[$id] : 'Nenhum');
            }
        }
        if (self::str($in, 'processoId') !== '') {
            $matter = self::none(self::str($in, 'processoId')) ? null : self::matterFor(self::str($in, 'processoId'));
            if ($matter?->id !== $e->matterId) {
                $set('matterId', 'Processo', self::matterName($e->matterId), $matter?->id, $matter->title ?? 'Nenhum');
            }
        }
        $number = self::none(self::str($in, 'numeroDocumento')) ? null : self::str($in, 'numeroDocumento');
        if ($number !== '' && $number !== $e->documentNumber) {
            $set('documentNumber', 'Documento', $e->documentNumber, $number, $number ?? 'Nenhum');
        }
        if ($patch === []) {
            return ['erro' => 'Nada a mudar: o que foi pedido já está assim no lançamento.'];
        }
        $scope = self::scope($in, $e);

        return [
            'card' => ['title' => 'Alterar lançamento', 'item' => $e->description, 'changes' => self::rows([...$rows, ['Alcance', null, $scope === 'following' ? 'Este e os próximos meses' : null]])],
            'input' => ['id' => $e->id, 'patch' => Controller::validated(Schemas::entryUpdateSchema(), $patch + ['scope' => $scope]), 'visto' => self::seen($e, array_keys($patch))],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyEdit(array $input): array
    {
        $e = $this->entry((string) ($input['id'] ?? ''));
        $this->requireSame($e, (array) ($input['visto'] ?? []));
        $patch = Controller::validated(Schemas::entryUpdateSchema(), (array) ($input['patch'] ?? []));
        if (Js::truthy($patch['matterId'] ?? null)) {
            self::matterFor((string) $patch['matterId']);
        }
        $out = $this->recording($e, fn () => $this->entries->update($e->id, $patch));

        return ['ok' => 'Lançamento alterado.', 'id' => $e->id, 'titulo' => $out['description'], 'link' => self::LINK.$e->id];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareSettle(array $in): array
    {
        $e = $this->entry(self::str($in, 'id'));
        $done = $e->direction === 'IN' ? 'Recebido' : 'Pago';
        if (self::str($in, 'situacao') === 'em_aberto') {
            if (! $e->settled) {
                return ['erro' => 'O lançamento já está em aberto.'];
            }

            return [
                'card' => [
                    'title' => 'Desfazer baixa', 'item' => $e->description, 'changes' => self::rows([['Situação', self::status($e), 'Em aberto'], ['Valor', null, self::reais($e->value)]]),
                    'warning' => Js::truthy($e->billId) ? 'A fatura deste lançamento também volta a ficar em aberto.' : null,
                ],
                'input' => ['id' => $e->id, 'settle' => false, 'visto' => self::seen($e, ['value', 'settledAt'])],
            ];
        }
        if (self::str($in, 'situacao') !== 'baixado') {
            return ['erro' => 'Informe em situacao: baixado ou em_aberto.'];
        }
        if ($e->settled) {
            return ['erro' => 'O lançamento já está baixado em '.OfficeContext::day($e->settledAt).'.'];
        }
        $date = self::str($in, 'data') !== '' ? self::date(self::str($in, 'data'), 'Data da baixa') : self::today();
        $accountId = self::str($in, 'conta') !== '' ? self::pick(self::str($in, 'conta'), self::accounts(), 'A conta') : null;

        return [
            'card' => [
                'title' => $e->direction === 'IN' ? 'Marcar como recebido' : 'Marcar como pago', 'item' => $e->description,
                'changes' => self::rows([
                    ['Situação', 'Em aberto', $done.' em '.self::br($date)], ['Valor', null, self::reais($e->value)], ['Contato', null, self::contactName($e->counterpartId)],
                    ['Conta', null, $accountId !== null ? self::accounts()[$accountId] : $e->account?->name],
                ]),
                'warning' => Js::truthy($e->billId) ? 'A fatura deste lançamento também fica paga.' : null,
            ],
            'input' => ['id' => $e->id, 'settle' => true, 'date' => $date, 'accountId' => $accountId, 'visto' => self::seen($e, ['value', 'counterpartId', ...($accountId === null ? ['accountId'] : [])])],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applySettle(array $input): array
    {
        $e = $this->entry((string) ($input['id'] ?? ''));
        $this->requireSame($e, (array) ($input['visto'] ?? []));
        if (($input['settle'] ?? null) === true) {
            $b = Controller::validated(Schemas::settleSchema(), ['date' => $input['date'] ?? '', 'accountId' => $input['accountId'] ?? null]);
            $this->recording($e, fn () => $this->entries->settle($e->id, $b['date'], $b['accountId']));
            $done = $e->direction === 'IN' ? 'Lançamento recebido.' : 'Lançamento pago.';
        } else {
            $this->recording($e, fn () => $this->entries->unsettle($e->id));
            $done = 'Baixa desfeita.';
        }

        return ['ok' => $done, 'id' => $e->id, 'titulo' => $e->description, 'link' => self::LINK.$e->id];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareRemoval(array $in): array
    {
        $e = $this->entry(self::str($in, 'id'));
        $scope = self::scope($in, $e);

        return [
            'card' => [
                'title' => 'Excluir lançamento', 'item' => $e->description, 'danger' => true, 'warning' => 'O lançamento sai do financeiro e não volta.',
                'changes' => self::rows([
                    ['Valor', null, self::reais($e->value)], ['Vencimento', null, OfficeContext::day($e->dueDate)], ['Situação', null, self::status($e)], ['Contato', null, self::contactName($e->counterpartId)],
                    ['Alcance', null, $scope === 'following' ? 'Este e os próximos meses' : null],
                ]),
            ],
            'input' => ['id' => $e->id, 'scope' => $scope, 'visto' => self::seen($e, ['value', 'dueDate', 'settled', 'counterpartId'])],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyRemoval(array $input): array
    {
        $e = $this->entry((string) ($input['id'] ?? ''));
        $this->requireSame($e, (array) ($input['visto'] ?? []));
        $this->entries->remove($e->id, ($input['scope'] ?? '') === 'following' ? 'following' : 'this');

        return ['ok' => 'Lançamento excluído.', 'titulo' => $e->description];
    }

    // ================================================================ apoio

    /** Lançamento do escritório, fora do segredo de justiça e das transferências entre contas. */
    private function entry(string $id): FinancialEntry
    {
        $e = $id !== '' ? FinancialEntry::query()->whereNull('deletedAt')->with(EntriesService::ENTRY_INCLUDE)->find($id) : null;
        if ($e === null) {
            throw self::no('Lançamento não encontrado: busque com buscar_lancamentos.');
        }
        if (OfficeSecrecy::covers($e)) {
            throw new AppError(422, 'CAPTAIN_SECRECY', OfficeContext::SECRECY);
        }
        if (Js::truthy($e->transferId)) {
            throw self::no('Transferência entre contas se muda na tela do Financeiro.');
        }

        return $e;
    }

    /**
     * Grava e guarda em `own` o que mudou no lançamento e nos outros da série dele, que "este e os próximos" alcança.
     *
     * @param  callable(): array<string, mixed>  $write
     * @return array<string, mixed>
     */
    private function recording(FinancialEntry $e, callable $write): array
    {
        $series = Js::truthy($e->recurrenceGroupId);
        $before = FinancialEntry::query()->where($series ? 'recurrenceGroupId' : 'id', $series ? $e->recurrenceGroupId : $e->id)->get()->keyBy('id');
        $out = $write();
        foreach (FinancialEntry::query()->whereIn('id', $before->keys()->all())->get() as $row) {
            $now = self::seen($row, array_keys($row->getAttributes()));
            $was = self::seen($before[$row->id], array_keys($now));
            $this->own[$row->id] = array_filter($now, static fn ($value, $field) => $value !== $was[$field], ARRAY_FILTER_USE_BOTH) + ($this->own[$row->id] ?? []);
        }

        return $out;
    }

    /** @param array<string, mixed> $seen */
    private function requireSame(FinancialEntry $e, array $seen): void
    {
        self::requireUnchanged('O lançamento', $e, $seen, $this->own[$e->id] ?? []);
    }

    /** @param array<string, mixed> $in */
    private static function kind(array $in, string $direction): ?string
    {
        $kind = self::KINDS[self::str($in, 'natureza')] ?? null;
        if ($kind !== null && ! in_array($kind, $direction === 'IN' ? Schemas::ENTRY_IN_KINDS : Schemas::ENTRY_OUT_KINDS, true)) {
            throw self::no($direction === 'IN' ? 'A receber, a natureza é avulso, adiantamento ou honorarios.' : 'A pagar, a natureza é avulso ou despesa_do_cliente.');
        }

        return $kind;
    }

    /** @param array<string, mixed> $in */
    private static function scope(array $in, FinancialEntry $e): string
    {
        return self::str($in, 'alcance') === 'este_e_proximos' && Js::truthy($e->recurrenceGroupId) ? 'following' : 'this';
    }

    private static function status(FinancialEntry $e): string
    {
        if ($e->settled) {
            return ($e->direction === 'IN' ? 'Recebido' : 'Pago').' em '.OfficeContext::day($e->settledAt);
        }

        return $e->dueDate->format('Y-m-d') < self::today() ? 'Vencido' : 'Em aberto';
    }

    private static function today(): string
    {
        return Carbon::now(OfficeContext::TZ)->toDateString();
    }

    /** Sem categoria pedida: com uma só ativa, ela; com várias, quem pede escolhe. */
    private function defaultCategory(): string
    {
        $all = self::categories();
        if (count($all) === 1) {
            return (string) array_key_first($all);
        }

        throw self::no($all === [] ? 'Nenhuma categoria ativa: cadastre em Financeiro.' : 'Informe a categoria. Cadastradas: '.implode(', ', array_slice($all, 0, 40)).'.');
    }

    /** @param array<string, string> $all id => nome */
    private static function pick(string $wanted, array $all, string $what): string
    {
        if (isset($all[$wanted])) {
            return $wanted;
        }
        // "Honorários" serve para "Receitas › Honorários", quando só uma termina assim.
        foreach ([static fn (string $n) => self::fold($n), static fn (string $n) => self::fold((string) last(explode(' › ', $n)))] as $as) {
            $found = array_keys(array_filter($all, static fn (string $n) => $as($n) === self::fold($wanted)));
            if (count($found) === 1) {
                return (string) $found[0];
            }
        }

        throw self::no($what.' «'.mb_substr($wanted, 0, 80).'» não está entre os cadastros ativos. '.($all !== [] ? 'Há: '.implode(', ', array_slice($all, 0, 40)).'.' : 'Não há nenhum cadastro.'));
    }

    /** @return array<string, string> */
    private static function accounts(): array
    {
        return FinancialAccount::query()->where('isActive', true)->orderByDesc('isDefault')->orderBy('name')->pluck('name', 'id')->all();
    }

    /** As que aceitam lançamento, com a categoria de cima no nome. @return array<string, string> */
    private static function categories(): array
    {
        $all = FinancialCategory::query()->where(static fn ($w) => $w->whereNull('defaultFor')->orWhere('defaultFor', '<>', FinancialSettingsService::TRANSFER_CATEGORY))->orderBy('name')->get(['id', 'name', 'parentId', 'allowsEntries', 'status']);
        $names = $all->pluck('name', 'id');

        return $all->where('allowsEntries', true)->where('status', 'ACTIVE')
            ->mapWithKeys(static fn (FinancialCategory $c) => [$c->id => (isset($names[$c->parentId]) ? $names[$c->parentId].' › ' : '').$c->name])->all();
    }

    /** @return array<string, string> */
    private static function costCenters(): array
    {
        return CostCenter::query()->where('status', 'ACTIVE')->orderBy('name')->pluck('name', 'id')->all();
    }
}
