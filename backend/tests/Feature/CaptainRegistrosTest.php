<?php

namespace Tests\Feature;

use App\Models\Comment;
use App\Models\Consultation;
use App\Models\ConsultationNote;
use App\Models\Contact;
use App\Models\Document;
use App\Models\FinancialAccount;
use App\Models\FinancialCategory;
use App\Models\FinancialEntry;
use App\Models\Matter;
use App\Models\MatterParty;
use App\Models\Publication;
use App\Models\StakeholderRole;
use App\Models\Tag;
use App\Modules\Tenants\TenantProvisioningService;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Vínculos e registros pelo Orvya IA: partes, etiquetas, comentários, atendimentos, publicações, documentos, ficha e lançamentos. */
class CaptainRegistrosTest extends TestCase
{
    use CaptainCartoes;

    protected function setUp(): void
    {
        parent::setUp();
        $this->startCaptain();
    }

    protected function tearDown(): void
    {
        $this->stopCaptain();
        parent::tearDown();
    }

    /** @param array<string, mixed> $t @param array<string, mixed> $data */
    private static function matter(array $t, array $data = []): Matter
    {
        return Matter::admin()->create($data + ['tenantId' => $t['tenant']->id, 'type' => 'LAWSUIT', 'title' => 'Souza x Banco', 'instance' => 'FIRST', 'visibility' => 'PUBLIC', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
    }

    /** @param array<string, mixed> $t @param array<string, mixed> $data */
    private static function contact(array $t, string $name, array $data = []): Contact
    {
        return Contact::admin()->create($data + ['tenantId' => $t['tenant']->id, 'kind' => 'PERSON', 'name' => $name, 'createdById' => $t['user']->id]);
    }

    public function test_vincula_altera_e_tira_um_contato_do_processo(): void
    {
        $t = $this->createTenantWithOwner();
        $m = self::matter($t);
        $author = StakeholderRole::admin()->whereNull('tenantId')->where('name', 'Autor')->firstOrFail();
        MatterParty::admin()->create(['tenantId' => $t['tenant']->id, 'matterId' => $m->id, 'contactId' => self::contact($t, 'Maria Souza')->id, 'isClient' => true, 'isMainClient' => true, 'roleId' => $author->id]);
        $ana = self::contact($t, 'Ana Lima');

        $p = $this->card($t['client'], 'editar_partes', ['id' => $m->id, 'acao' => 'adicionar', 'contatoId' => $ana->id, 'qualificacao' => 'Testemunha', 'polo' => 'terceiro']);
        $this->assertSame(['Ana Lima', 'Testemunha', 'Terceiro', 'Não'], array_values(self::lines($p['card'])));
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $party = MatterParty::admin()->where('matterId', $m->id)->where('contactId', $ana->id)->sole();
        $this->assertSame(['THIRD', false], [$party->pole, $party->isClient]);
        $this->assertStringContainsString('já é parte', $this->refusal($t['client'], 'editar_partes', ['id' => $m->id, 'acao' => 'adicionar', 'nome' => 'ana lima']));

        $p = $this->card($t['client'], 'editar_partes', ['id' => $m->id, 'acao' => 'alterar', 'nome' => 'Ana Lima', 'cliente' => true]);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $this->assertTrue($party->refresh()->isClient);

        $p = $this->card($t['client'], 'editar_partes', ['id' => $m->id, 'acao' => 'remover', 'contatoId' => $ana->id]);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $this->assertSame(1, MatterParty::admin()->where('matterId', $m->id)->count());
        $this->assertTrue(Contact::admin()->where('id', $ana->id)->whereNull('deletedAt')->exists());
        $this->assertStringContainsString('ao menos um cliente', $this->refusal($t['client'], 'editar_partes', ['id' => $m->id, 'acao' => 'remover', 'nome' => 'Maria Souza']));
    }

    public function test_etiqueta_e_comentario(): void
    {
        $t = $this->createTenantWithOwner();
        $ana = self::contact($t, 'Ana Lima');
        $tag = Tag::admin()->create(['tenantId' => $t['tenant']->id, 'name' => 'Urgente', 'color' => 'red']);

        $this->assertStringContainsString('Cadastradas: Urgente', $this->refusal($t['client'], 'etiquetar', ['tipo' => 'contato', 'id' => $ana->id, 'adicionar' => ['VIP']]));
        $this->assertSame('done', $this->answer($t['client'], $this->card($t['client'], 'etiquetar', ['tipo' => 'contato', 'id' => $ana->id, 'adicionar' => ['urgente']]))[0]['state']);
        $this->assertSame([$tag->id], $ana->refresh()->tagIds);

        $this->assertSame('done', $this->answer($t['client'], $this->card($t['client'], 'comentar', ['tipo' => 'contato', 'id' => $ana->id, 'texto' => 'Prefere falar à tarde.']))[0]['state']);
        $this->assertSame('Prefere falar à tarde.', Comment::admin()->where('tenantId', $t['tenant']->id)->sole()->text);
    }

    public function test_atendimento_do_comeco_ao_fim(): void
    {
        $t = $this->createTenantWithOwner();
        $ana = self::contact($t, 'Ana Lima', ['isClient' => true]);
        $m = self::matter($t);

        $p = $this->card($t['client'], 'criar_atendimento', ['assunto' => 'Rescisão', 'clienteIds' => [$ana->id], 'registro' => "Trouxe o contrato.\n\nVolta <segunda>."]);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $c = Consultation::admin()->where('tenantId', $t['tenant']->id)->sole();
        $this->assertStringContainsString('&lt;segunda&gt;', ConsultationNote::admin()->where('consultationId', $c->id)->sole()->contentHtml);

        $p = $this->card($t['client'], 'editar_atendimento', ['id' => $c->id, 'processoId' => $m->id, 'registrar' => 'Assinou a procuração.', 'aguardando' => 'cliente']);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $c->refresh();
        $this->assertSame([$m->id, 'CLIENT', 'Rescisão', [$ana->id]], [$c->matterId, $c->waitingOn, $c->subject, $c->clientIds]);
        $this->assertSame(2, ConsultationNote::admin()->where('consultationId', $c->id)->count());

        $this->assertSame('done', $this->answer($t['client'], $this->card($t['client'], 'excluir_atendimento', ['id' => $c->id]))[0]['state']);
        $this->assertNotNull($c->refresh()->deletedAt);
    }

    public function test_atendimento_mudado_por_uma_colega_enquanto_o_cartao_esperava(): void
    {
        $t = $this->createTenantWithOwner();
        [$ana, $bruno, $carla] = array_map(static fn (string $name) => self::contact($t, $name, ['isClient' => true])->id, ['Ana Lima', 'Bruno Reis', 'Carla Dias']);
        $c = Consultation::admin()->create(['tenantId' => $t['tenant']->id, 'subject' => 'Rescisão', 'clientIds' => [$ana], 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);

        // A lista mudou no intervalo: entra quem o cartão disse, e quem a colega pôs continua.
        $p = $this->card($t['client'], 'editar_atendimento', ['id' => $c->id, 'adicionarClientes' => [$carla]]);
        $this->assertSame('Ana Lima -> Ana Lima, Carla Dias', self::lines($p['card'])['Clientes']);
        $c->update(['clientIds' => [$ana, $bruno]]);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $this->assertSame([$ana, $bruno, $carla], $c->refresh()->clientIds);

        // Dois cartões da mesma resposta valem, cada um no que mostrou.
        $p = $this->propose($t['client'], [['editar_atendimento', ['id' => $c->id, 'removerClientes' => [$bruno]]], ['editar_atendimento', ['id' => $c->id, 'removerClientes' => [$carla], 'aguardando' => 'cliente']]]);
        $this->assertSame(['done', 'done'], array_column($this->answer($t['client'], $p), 'state'));
        $this->assertSame([[$ana], 'CLIENT'], [$c->refresh()->clientIds, $c->waitingOn]);

        // O assunto do cartão não é mais o do atendimento.
        $p = $this->card($t['client'], 'editar_atendimento', ['id' => $c->id, 'assunto' => 'Acordo', 'registrar' => 'Aceitou a proposta.']);
        $c->update(['subject' => 'Da colega']);
        $end = $this->answer($t['client'], $p)[0];
        $this->assertSame('failed', $end['state']);
        $this->assertStringContainsString('O atendimento mudou depois do pedido', $end['error']);
        $this->assertSame(['Da colega', 0], [$c->refresh()->subject, ConsultationNote::admin()->where('consultationId', $c->id)->count()]);
    }

    public function test_publicacao_vinculada_e_dispensada(): void
    {
        $t = $this->createTenantWithOwner();
        $this->setPlanFunctions($t['tenant']->id, ['publications' => true]);
        $m = self::matter($t);
        $pub = Publication::admin()->create(['tenantId' => $t['tenant']->id, 'source' => 'IMPORT', 'publishedAt' => Carbon::parse('2026-12-01 12:00:00'), 'content' => 'Intime-se.', 'status' => 'RECEIVED']);

        $this->assertSame('done', $this->answer($t['client'], $this->card($t['client'], 'tratar_publicacao', ['id' => $pub->id, 'acao' => 'vincular', 'processoId' => $m->id]))[0]['state']);
        $this->assertSame($m->id, $pub->refresh()->matterId);
        $this->assertSame('done', $this->answer($t['client'], $this->card($t['client'], 'tratar_publicacao', ['id' => $pub->id, 'acao' => 'dispensar']))[0]['state']);
        $this->assertSame('REJECTED', $pub->refresh()->status);
    }

    public function test_documento_vinculado_e_compartilhado(): void
    {
        $t = $this->createTenantWithOwner();
        $m = self::matter($t);
        $id = $t['client']->upload('/documents', 'files', "%PDF-1.7\n%%EOF", 'contrato.pdf', ['description' => 'Contrato'])->assertCreated()->json('0.id');
        $p = $this->card($t['client'], 'editar_documento', ['id' => $id, 'titulo' => 'Contrato assinado', 'processoId' => $m->id, 'compartilharComCliente' => true]);
        $this->assertStringContainsString('portal', $p['card']['warning']);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $d = Document::admin()->findOrFail($id);
        $this->assertSame(['Contrato assinado', $m->id, true], [$d->description, $d->matterId, $d->shareWithClient]);
    }

    public function test_ficha_completa_do_contato(): void
    {
        $t = $this->createTenantWithOwner();
        $ana = self::contact($t, 'Ana Lima', ['documents' => ['cpf' => '52998224725']]);
        $this->assertStringContainsString('Faltam dados do endereço', $this->refusal($t['client'], 'editar_contato', ['id' => $ana->id, 'endereco' => ['logradouro' => 'Rua A']]));

        $p = $this->card($t['client'], 'editar_contato', ['id' => $ana->id, 'nacionalidade' => 'Brasileira', 'genero' => 'F', 'rg' => '12.345.678-9', 'rgOrgao' => 'SSP/PR',
            'endereco' => ['cep' => '80000-000', 'logradouro' => 'Rua A', 'numero' => '10', 'bairro' => 'Centro', 'cidade' => 'Curitiba', 'uf' => 'PR']]);
        $lines = self::lines($p['card']);
        $this->assertSame(['— -> Feminino', '— -> Rua A, 10, Centro, Curitiba/PR, CEP 80000-000'], [$lines['Gênero'], $lines['Endereço']]);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $ana->refresh();
        $this->assertSame(['Brasileira', 'F', 'Curitiba'], [$ana->nationality, $ana->gender, $ana->addresses[0]['city']]);
        // O CPF que já estava na ficha continua.
        $this->assertSame(['52998224725', '12.345.678-9', 'SSP/PR'], [$ana->documents['cpf'], $ana->documents['rg']['number'], $ana->documents['rg']['issuer']]);
    }

    public function test_lancamento_criado_baixado_e_excluido(): void
    {
        $t = $this->createTenantWithOwner();
        $this->setPlanFunctions($t['tenant']->id, ['financial' => true]);
        app(TenantProvisioningService::class)->provision($t['tenant']->id, $t['user']->id);
        $ana = self::contact($t, 'Ana Lima');
        $category = FinancialCategory::admin()->where('tenantId', $t['tenant']->id)->where('allowsEntries', true)->where('status', 'ACTIVE')->firstOrFail();
        $account = FinancialAccount::admin()->where('tenantId', $t['tenant']->id)->where('isDefault', true)->firstOrFail();

        $p = $this->card($t['client'], 'criar_lancamento', ['tipo' => 'receber', 'descricao' => 'Honorários', 'valor' => 'R$ 1.500,50', 'vencimento' => '2027-01-10', 'contatoId' => $ana->id, 'categoria' => $category->id, 'natureza' => 'honorarios']);
        $this->assertSame(['R$ 1.500,50', '10/01/2027', 'Ana Lima', $account->name], [self::lines($p['card'])['Valor'], self::lines($p['card'])['Vencimento'], self::lines($p['card'])['Receber de'], self::lines($p['card'])['Conta']]);
        $this->assertSame('done', $this->answer($t['client'], $p)[0]['state']);
        $e = FinancialEntry::admin()->where('tenantId', $t['tenant']->id)->sole();
        $this->assertSame(['1500.50', 'HONORARY', false], [number_format((float) $e->value, 2, '.', ''), $e->kind, $e->settled]);

        $this->assertSame('done', $this->answer($t['client'], $this->card($t['client'], 'mudar_situacao_lancamento', ['id' => $e->id, 'situacao' => 'baixado', 'data' => '2027-01-09']))[0]['state']);
        $this->assertSame([true, '2027-01-09'], [$e->refresh()->settled, $e->settledAt->format('Y-m-d')]);
        $this->assertSame('done', $this->answer($t['client'], $this->card($t['client'], 'excluir_lancamento', ['id' => $e->id]))[0]['state']);
        $this->assertNotNull($e->refresh()->deletedAt);
    }

    public function test_lancamento_mudado_por_uma_colega_enquanto_o_cartao_esperava(): void
    {
        $t = $this->createTenantWithOwner();
        $this->setPlanFunctions($t['tenant']->id, ['financial' => true]);
        app(TenantProvisioningService::class)->provision($t['tenant']->id, $t['user']->id);
        $category = FinancialCategory::admin()->where('tenantId', $t['tenant']->id)->where('allowsEntries', true)->where('status', 'ACTIVE')->firstOrFail();
        $account = FinancialAccount::admin()->where('tenantId', $t['tenant']->id)->where('isDefault', true)->firstOrFail();
        $entry = static fn () => FinancialEntry::admin()->create(['tenantId' => $t['tenant']->id, 'direction' => 'IN', 'kind' => 'STANDALONE', 'dueDate' => '2027-01-10', 'description' => 'Honorários', 'value' => '100.00', 'categoryId' => $category->id, 'accountId' => $account->id, 'createdById' => $t['user']->id]);

        foreach (['mudar_situacao_lancamento' => ['situacao' => 'baixado'], 'editar_lancamento' => ['valor' => '150'], 'excluir_lancamento' => []] as $tool => $input) {
            $e = $entry();
            $p = $this->card($t['client'], $tool, ['id' => $e->id] + $input);
            $e->update(['value' => '250.00']);
            $end = $this->answer($t['client'], $p)[0];
            $this->assertSame('failed', $end['state'], $tool);
            $this->assertStringContainsString('O lançamento mudou depois do pedido', $end['error']);
            $this->assertSame(['250', false, null], [$e->refresh()->value, $e->settled, $e->deletedAt], $tool);
        }

        // O que o cartão não mostrou pode mudar, e os dois cartões do mesmo pedido valem.
        $e = $entry();
        $p = $this->propose($t['client'], [['editar_lancamento', ['id' => $e->id, 'valor' => '150']], ['mudar_situacao_lancamento', ['id' => $e->id, 'situacao' => 'baixado', 'data' => '2027-01-09']]]);
        $e->update(['documentNumber' => 'NF 12']);
        $this->assertSame(['done', 'done'], array_column($this->answer($t['client'], $p), 'state'));
        $this->assertSame(['150', true, 'NF 12'], [$e->refresh()->value, $e->settled, $e->documentNumber]);

        // Valem também quando um deles alcança os próximos meses ou desfaz a baixa que o outro mostrou.
        [$january, $february] = [$entry(), $entry()];
        foreach (['2027-01-10' => $january, '2027-02-10' => $february] as $due => $month) {
            $month->update(['dueDate' => $due, 'recurringMonthly' => true, 'recurrenceGroupId' => $january->id]);
        }
        $p = $this->propose($t['client'], [
            ['editar_lancamento', ['id' => $january->id, 'valor' => '150', 'alcance' => 'este_e_proximos']],
            ['mudar_situacao_lancamento', ['id' => $february->id, 'situacao' => 'baixado', 'data' => '2027-01-09']],
        ]);
        $this->assertSame(['done', 'done'], array_column($this->answer($t['client'], $p), 'state'));
        $this->assertSame(['150', true], [$february->refresh()->value, $february->settled]);
        $p = $this->propose($t['client'], [
            ['mudar_situacao_lancamento', ['id' => $february->id, 'situacao' => 'em_aberto']],
            ['excluir_lancamento', ['id' => $february->id]],
        ]);
        $this->assertSame(['done', 'done'], array_column($this->answer($t['client'], $p), 'state'));
        $this->assertNotNull($february->refresh()->deletedAt);
    }

    public function test_sem_acesso_ao_financeiro_nao_ha_lancamento(): void
    {
        $t = $this->createTenantWithOwner();
        $this->setPlanFunctions($t['tenant']->id, ['financial' => true]);
        $colleague = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $this->card($colleague['client'], 'comentar', ['tipo' => 'contato', 'id' => self::contact($t, 'Ana Lima')->id, 'texto' => 'Oi']);
        $names = $this->llm->calls[0]['tools'];
        $this->assertContains('editar_partes', $names);
        $this->assertSame([], array_values(array_filter($names, static fn (string $n) => str_contains($n, 'lancamento'))));
    }
}
