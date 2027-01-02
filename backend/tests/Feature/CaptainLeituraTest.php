<?php

namespace Tests\Feature;

use App\Core\Services\SettingsService;
use App\Core\Services\StorageService;
use App\Models\Activity;
use App\Models\Consultation;
use App\Models\ConsultationNote;
use App\Models\Contact;
use App\Models\DebtCalculation;
use App\Models\Document;
use App\Models\DocumentTemplate;
use App\Models\Matter;
use App\Models\MatterParty;
use App\Models\Movement;
use App\Models\Publication;
use App\Models\StakeholderRole;
use App\Modules\Captain\Office\FakeOfficeLlm;
use App\Modules\Captain\Office\OfficeChat;
use App\Modules\Captain\Office\OfficeLlm;
use App\Modules\Captain\Office\OfficePolicy;
use Illuminate\Support\Carbon;
use Tests\ApiClient;
use Tests\TestCase;

/** O que as consultas do Orvya IA devolvem ao modelo: o marco do prazo de cada publicação e o total de cada lista. */
class CaptainLeituraTest extends TestCase
{
    private FakeOfficeLlm $llm;

    protected function setUp(): void
    {
        parent::setUp();
        $this->llm = new FakeOfficeLlm;
        $this->app->instance(OfficeLlm::class, $this->llm);
        config(['orvya.captain.anthropic_key' => 'sk-ant-plataforma-'.str_repeat('x', 20)]);
        $sa = $this->createSuperAdmin();
        $sa['client']->put('/superadmin/captain/offices/policy', ['enabled' => true])->assertOk();
    }

    protected function tearDown(): void
    {
        app(SettingsService::class)->remove(OfficePolicy::KEY);
        parent::tearDown();
    }

    /**
     * @param  list<array{0: string, 1: array<string, mixed>}>  $tools
     * @return list<mixed>
     */
    private function ask(ApiClient $client, array $tools): array
    {
        $from = count($this->llm->toolResults);
        $this->llm->script = [['tools' => $tools, 'text' => 'ok']];
        $client->post('/captain/copilot', ['message' => 'Consulte'])->assertOk();

        return array_column(array_slice($this->llm->toolResults, $from), 'result');
    }

    /** @param array<string, mixed> $t @param array<string, mixed> $data */
    private static function matter(array $t, string $title, array $data = []): Matter
    {
        return Matter::admin()->create($data + ['tenantId' => $t['tenant']->id, 'type' => 'LAWSUIT', 'title' => $title, 'visibility' => 'PUBLIC', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
    }

    /** @param array<string, mixed> $t @param array<string, mixed> $data */
    private static function publication(array $t, Carbon $at, array $data = []): Publication
    {
        return Publication::admin()->create($data + ['tenantId' => $t['tenant']->id, 'source' => 'DJEN', 'publishedAt' => $at, 'content' => 'Intime-se o autor para réplica no prazo de 15 dias.', 'status' => 'RECEIVED']);
    }

    public function test_prazo_da_publicacao_no_chat_e_o_mesmo_do_botao(): void
    {
        $t = $this->createTenantWithOwner();
        $day = Carbon::now('America/Sao_Paulo')->subDays(2)->setTime(12, 0);
        $analysis = ['resumo' => 'Réplica.', 'ato' => 'INTIMACAO', 'atoDescricao' => 'Réplica', 'providencia' => 'Apresentar réplica.', 'prazo' => ['existe' => true, 'dias' => 15, 'contagem' => 'UTEIS', 'finalidade' => 'Réplica', 'fundamento' => '15 dias'],
            'audiencia' => ['existe' => false], 'tarefa' => ['existe' => false], 'pontosDeAtencao' => []];
        // A importação antiga gravou só a data, à meia-noite UTC: véspera em Brasília.
        $pure = Carbon::parse($day->format('Y-m-d').'T00:00:00Z');
        foreach ([['DJEN', 'disponibilizacao', $day], ['IMPORT', 'publicacao', $day], ['IMPORT', 'publicacao', $pure]] as [$source, $mark, $at]) {
            $p = self::publication($t, $at->copy()->utc(), ['source' => $source]);
            $this->llm->script = [['text' => json_encode($analysis)]];
            $button = $t['client']->post("/captain/tasks/publications/{$p->id}", [])->assertOk()->json('result.suggestions.0.dueDate');

            [$list, $one] = $this->ask($t['client'], [['listar_publicacoes', []], ['ver_publicacao', ['id' => $p->id]]]);
            $this->assertSame($mark, $one['marco'] ?? null, "ver_publicacao, $source");
            $listed = collect($list['itens'] ?? $list)->firstWhere('id', $p->id);
            $this->assertSame($mark, $listed['marco'] ?? null, "listar_publicacoes, $source");
            $this->assertSame([$day->format('d/m/Y'), $day->format('d/m/Y')], [$one['data'], $listed['data']], $source);
            [$calc] = $this->ask($t['client'], [['calcular_prazo', ['data' => $day->format('Y-m-d'), 'dias' => 15, 'marco' => $one['marco']]]]);
            $this->assertSame($button, $calc['vencimento'], $source);
        }

        // A triagem não manda mais tratar toda data como a da publicação.
        $this->assertStringNotContainsString('marco "publicacao"', OfficeChat::SKILLS['publicacoes']['prompt']);
        $this->assertStringContainsString('marco', OfficeChat::SKILLS['publicacoes']['prompt']);
        $this->assertStringContainsString('marco que ela traz', end($this->llm->calls)['descriptions']['calcular_prazo']);
    }

    /** Ação penal com réu preso: dias corridos e sem a suspensão de fim de ano, no botão e no chat. */
    public function test_prazo_penal_com_reu_preso_corre_no_recesso(): void
    {
        $t = $this->createTenantWithOwner();
        $p = self::publication($t, Carbon::parse('2027-01-04T15:00:00Z'), ['source' => 'IMPORT', 'content' => '1ª Vara Criminal. Ação Penal. Réu preso. Apresente alegações finais no prazo de 5 dias.']);
        $analysis = ['resumo' => 'Alegações finais.', 'ato' => 'INTIMACAO', 'atoDescricao' => 'Alegações', 'providencia' => 'Apresentar alegações.', 'prazo' => ['existe' => true, 'dias' => 5, 'contagem' => 'UTEIS', 'finalidade' => 'Alegações finais', 'fundamento' => '5 dias'],
            'audiencia' => ['existe' => false], 'tarefa' => ['existe' => false], 'pontosDeAtencao' => []];
        $this->llm->script = [['text' => json_encode($analysis)]];
        $button = $t['client']->post("/captain/tasks/publications/{$p->id}", [])->assertOk()->json('result.suggestions.0');
        $this->assertStringContainsString('sem a suspensão de 20/12 a 20/01', $button['reason']);

        $deadline = ['data' => '2027-01-04', 'dias' => 5, 'marco' => 'publicacao'];
        [$calc, $civil, $other] = $this->ask($t['client'], [['calcular_prazo', $deadline + ['publicacaoId' => $p->id]], ['calcular_prazo', $deadline], ['calcular_prazo', $deadline + ['publicacaoId' => 'nao-existe']]]);
        $this->assertSame([$button['dueDate'], '2027-01-11'], [$calc['vencimento'], $calc['vencimento']]);
        $this->assertStringContainsString('réu preso', implode(' ', $civil['avisos'] ?? []), 'sem o processo, avisa da exceção');
        $this->assertArrayHasKey('erro', $other);
    }

    public function test_andamento_que_veio_de_publicacao_do_djen_diz_que_a_data_e_a_da_disponibilizacao(): void
    {
        $t = $this->createTenantWithOwner();
        $m = self::matter($t, 'Ação de cobrança');
        $at = Carbon::now()->subDays(3);
        $make = static function (array $data) use ($t, $m, $at) {
            $p = self::publication($t, $at, $data + ['matterId' => $m->id]);

            return Movement::admin()->create(['tenantId' => $t['tenant']->id, 'matterId' => $m->id, 'source' => 'PUBLICATION', 'sourceKey' => 'publication:'.$p->id, 'occurredAt' => $at, 'contentHtml' => '<p>'.$p->content.'</p>']);
        };
        $djen = $make(['content' => 'Vista do DJEN.']);
        $imported = $make(['source' => 'IMPORT', 'content' => 'Vista importada.']);
        $manual = Movement::admin()->create(['tenantId' => $t['tenant']->id, 'matterId' => $m->id, 'source' => 'MANUAL', 'occurredAt' => $at, 'contentHtml' => '<p>Reunião.</p>']);
        // Da importação antiga, só com a data: véspera em Brasília, e a data que vale é a dela.
        $pure = Movement::admin()->create(['tenantId' => $t['tenant']->id, 'matterId' => $m->id, 'source' => 'PUBLICATION', 'sourceKey' => 'publication:antiga', 'occurredAt' => '2026-06-10T00:00:00Z', 'contentHtml' => '<p>Vista antiga.</p>']);

        [$found, $matter] = $this->ask($t['client'], [['buscar_andamentos', ['processoId' => $m->id]], ['ver_processo', ['id' => $m->id]]]);

        $items = collect($found['itens'] ?? $found)->keyBy('id');
        $marks = [$items[$djen->id]['marco'] ?? null, $items[$imported->id]['marco'] ?? null, $items[$manual->id]['marco'] ?? null];
        $this->assertSame(['disponibilizacao', 'publicacao', null], $marks);
        $lines = implode("\n", $matter['andamentos']);
        $this->assertSame('10/06/2026', $items[$pure->id]['data']);
        $this->assertStringContainsString('[10/06/2026] (publicação) Vista antiga.', $lines);
        $this->assertStringContainsString('(publicação, data de disponibilização) Vista do DJEN.', $lines);
        $this->assertStringContainsString('(publicação) Vista importada.', $lines);
    }

    public function test_listas_cortadas_trazem_o_total_e_o_aviso(): void
    {
        $t = $this->createTenantWithOwner();
        $tid = $t['tenant']->id;
        $u = $t['user']->id;
        $client = Contact::admin()->create(['tenantId' => $tid, 'kind' => 'PERSON', 'name' => 'Cliente Grande', 'isClient' => true, 'createdById' => $u]);
        $role = StakeholderRole::admin()->create(['tenantId' => $tid, 'name' => 'Autor']);
        for ($i = 1; $i <= 17; $i++) {
            $m = self::matter($t, "Execução $i", $i === 17 ? ['cnjNumber' => '10099988820268260001'] : []);
            MatterParty::admin()->create(['tenantId' => $tid, 'matterId' => $m->id, 'contactId' => $client->id, 'roleId' => $role->id, 'isClient' => true]);
            Activity::admin()->create(['tenantId' => $tid, 'type' => 'TASK', 'title' => "Tarefa $i", 'dueDate' => Carbon::now()->addDays($i)->toDateString(), 'matterId' => $m->id, 'responsibleId' => $u, 'createdById' => $u]);
            Document::admin()->create(['tenantId' => $tid, 'kind' => 'LINK', 'description' => "Peça Alfa $i", 'url' => 'https://example.com', 'responsibleId' => $u, 'createdById' => $u]);
            Contact::admin()->create(['tenantId' => $tid, 'kind' => 'PERSON', 'name' => "Beltrano $i", 'createdById' => $u]);
        }
        for ($i = 1; $i <= 33; $i++) {
            Movement::admin()->create(['tenantId' => $tid, 'matterId' => $m->id, 'source' => 'MANUAL', 'occurredAt' => Carbon::now()->subMinutes($i), 'contentHtml' => "<p>Andamento $i</p>"]);
        }

        [$matters, $contacts, $documents, $movements, $contact, $few] = $this->ask($t['client'], [
            ['buscar_processos', ['termo' => 'Grande']], ['buscar_contatos', ['termo' => 'Beltrano']], ['buscar_documentos', ['termo' => 'Alfa']], ['buscar_andamentos', ['processoId' => $m->id]], ['ver_contato', ['id' => $client->id]], ['buscar_processos', ['termo' => '10099988820268260001']],
        ]);

        foreach (['processos' => [$matters, 17, 10], 'contatos' => [$contacts, 17, 10], 'documentos' => [$documents, 17, 15], 'andamentos' => [$movements, 33, 30], 'processos do contato' => [$contact['processos'], 17, 15], 'atividades do contato' => [$contact['proximasAtividades'], 17, 10]] as $what => [$list, $total, $shown]) {
            $this->assertSame([$total, $shown], [$list['total'] ?? null, count($list['itens'] ?? [])], $what);
            $this->assertStringStartsWith("Mostrando $shown de $total", $list['observacao'] ?? '', $what);
        }
        // As próximas atividades são de todos os processos do contato, e não só dos que couberam na lista.
        $this->assertSame('Tarefa 1', $contact['proximasAtividades']['itens'][0]['titulo']);
        // Sem corte, só o total.
        $this->assertSame(1, $few['total']);
        $this->assertArrayNotHasKey('observacao', $few);
    }

    public function test_calculos_atrasados_e_modelos_tambem_trazem_o_total(): void
    {
        $t = $this->createTenantWithOwner();
        $tid = $t['tenant']->id;
        $u = $t['user']->id;
        $this->setPlanFunctions($tid, []);
        for ($i = 1; $i <= 16; $i++) {
            DebtCalculation::admin()->create(['tenantId' => $tid, 'description' => "Dívida $i", 'createdById' => $u, 'updateDate' => '2026-11-01', 'indexCode' => 'NONE', 'interestRule' => ['kind' => 'NONE'], 'penalty' => ['kind' => 'NONE'], 'attorneyFee' => ['kind' => 'NONE']]);
            Activity::admin()->create(['tenantId' => $tid, 'type' => 'DEADLINE', 'title' => "Prazo $i", 'dueDate' => Carbon::now()->subDays($i + 1)->toDateString(), 'responsibleId' => $u, 'createdById' => $u]);
        }
        for ($i = 1; $i <= 81; $i++) {
            DocumentTemplate::admin()->create(['tenantId' => $tid, 'title' => "Modelo $i", 'position' => $i]);
        }

        [$calculations, $deadlines, $templates] = $this->ask($t['client'], [['listar_calculos', []], ['listar_prazos', []], ['listar_modelos', []]]);

        $this->assertSame([16, 15], [$calculations['total'], count($calculations['itens'])]);
        $this->assertStringStartsWith('Mostrando 15 de 16', $calculations['observacao']);
        $this->assertSame([16, 10], [$deadlines['atrasados']['total'], count($deadlines['atrasados']['itens'])]);
        $this->assertStringStartsWith('Mostrando 10 de 16', $deadlines['atrasados']['observacao']);
        $this->assertSame([81, 80], [$templates['total'], count($templates['modelos'])]);
        $this->assertStringStartsWith('Mostrando 80 de 81', $templates['observacao']);
    }

    public function test_publicacoes_do_dia_passam_da_primeira_pagina(): void
    {
        $t = $this->createTenantWithOwner();
        for ($i = 1; $i <= 23; $i++) {
            self::publication($t, Carbon::now()->subHours(2), ['content' => "Intimação $i."]);
        }

        [$first, $second, $beyond] = $this->ask($t['client'], [['listar_publicacoes', ['dias' => 3]], ['listar_publicacoes', ['dias' => 3, 'pagina' => 2]], ['listar_publicacoes', ['dias' => 3, 'pagina' => 3]]]);

        $this->assertSame([23, 20], [$first['total'] ?? null, count($first['itens'] ?? [])]);
        $this->assertStringContainsString('pagina=2', $first['observacao']);
        $this->assertSame([23, 3], [$second['total'], count($second['itens'])]);
        $this->assertArrayNotHasKey('observacao', $second);
        $this->assertCount(23, array_unique([...array_column($first['itens'], 'id'), ...array_column($second['itens'], 'id')]));
        $this->assertSame([23, []], [$beyond['total'], $beyond['itens']]);
    }

    /** Empresa que já foi cadastrada como pessoa física guarda os dois documentos: a busca devolve o CNPJ. */
    public function test_busca_de_contatos_traz_o_cnpj_da_empresa_que_tem_tambem_um_cpf(): void
    {
        $t = $this->createTenantWithOwner();
        Contact::admin()->create(['tenantId' => $t['tenant']->id, 'kind' => 'COMPANY', 'name' => 'Padaria Exemplo', 'documents' => ['cpf' => '52998224725', 'cnpj' => '11222333000181'], 'createdById' => $t['user']->id]);

        [$found] = $this->ask($t['client'], [['buscar_contatos', ['termo' => 'Padaria']]]);

        $this->assertSame(['Padaria Exemplo', '11.222.333/0001-81'], [$found['itens'][0]['nome'] ?? null, $found['itens'][0]['documento'] ?? null]);
    }

    public function test_texto_e_lista_cortados_dizem_que_foram_cortados(): void
    {
        $t = $this->createTenantWithOwner();
        $tid = $t['tenant']->id;
        $long = str_repeat('palavra ', 900);
        $m = self::matter($t, 'Ação longa', ['notes' => $long]);
        $c = Contact::admin()->create(['tenantId' => $tid, 'kind' => 'PERSON', 'name' => 'Ana', 'comments' => $long, 'createdById' => $t['user']->id]);
        $a = Activity::admin()->create(['tenantId' => $tid, 'type' => 'TASK', 'title' => 'Tarefa', 'description' => $long, 'matterId' => $m->id, 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
        for ($i = 1; $i <= 11; $i++) {
            Activity::admin()->create(['tenantId' => $tid, 'type' => 'TASK', 'title' => "Tarefa $i", 'matterId' => $m->id, 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
        }
        $template = DocumentTemplate::admin()->create(['tenantId' => $tid, 'title' => 'Modelo longo', 'contentHtml' => '<p>'.str_repeat('palavra ', 4000).'</p>']);

        [$matter, $contact, $activity, $model] = $this->ask($t['client'], [['ver_processo', ['id' => $m->id]], ['ver_contato', ['id' => $c->id]], ['ver_atividade', ['id' => $a->id]], ['ver_modelo', ['id' => $template->id]]]);

        foreach (['observacoes do processo' => $matter['observacoes'], 'observacoes do contato' => $contact['observacoes'], 'descricao da atividade' => $activity['descricao']] as $what => $text) {
            $this->assertStringEndsWith(' [cortado]', $text, $what);
        }
        $this->assertTrue($model['cortado'] ?? null);
        $this->assertSame([12, 10], [$matter['proximasAtividades']['total'] ?? null, count($matter['proximasAtividades']['itens'] ?? [])]);
    }

    public function test_pdf_com_paginas_demais_e_avisado_tambem_quando_vem_comprimido(): void
    {
        $t = $this->createTenantWithOwner();
        $read = function (int $pages, bool $packed) use ($t): array {
            $objects = str_repeat('<</Type/Page/Parent 2 0 R>> ', $pages);
            $data = (string) gzcompress($objects);
            $pdf = "%PDF-1.5\n".($packed ? "3 0 obj\n<</Type/ObjStm/N {$pages}/First 0/Filter/FlateDecode/Length ".strlen($data).">>\nstream\r\n{$data}\r\nendstream\nendobj" : $objects)."\n%%EOF";
            $key = app(StorageService::class)->key($t['tenant']->id, 'documents', self::uid().'.pdf');
            app(StorageService::class)->put($key, $pdf, 'application/pdf');
            $d = Document::admin()->create(['tenantId' => $t['tenant']->id, 'kind' => 'STANDARD', 'description' => 'Autos', 'storageKey' => $key, 'fileName' => 'autos.pdf', 'mimeType' => 'application/pdf', 'sizeBytes' => strlen($pdf), 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);

            return $this->ask($t['client'], [['ver_documento', ['id' => $d->id]]])[0];
        };
        foreach ([false, true] as $packed) {
            $this->assertArrayHasKey('__anexo', $read(100, $packed));
            $long = $read(101, $packed);
            $this->assertArrayNotHasKey('__anexo', $long);
            $this->assertSame(101, $long['paginas'] ?? null);
            $this->assertStringContainsString('mais de 100 páginas', $long['aviso']);
        }
    }

    public function test_documentos_dos_andamentos_avisam_que_so_os_mais_recentes_foram_consultados(): void
    {
        $t = $this->createTenantWithOwner();
        // Sem número CNJ: nenhuma consulta sai para o tribunal, e todos ficam sem resposta.
        $m = self::matter($t, 'Ação no tribunal');
        for ($i = 1; $i <= 21; $i++) {
            $last = Movement::admin()->create(['tenantId' => $t['tenant']->id, 'matterId' => $m->id, 'source' => 'AUTOMATIC', 'sourceKey' => "TJPR:PROJUDI:$i", 'occurredAt' => Carbon::now()->subDays(30 - $i), 'contentHtml' => "<p>Ato $i</p>"]);
        }

        [$all, $one] = $this->ask($t['client'], [['listar_documentos_dos_andamentos', ['processoId' => $m->id]], ['listar_documentos_dos_andamentos', ['processoId' => $m->id, 'andamentoIds' => [$last->id]]]]);

        $this->assertCount(20, $all['semResposta']);
        $this->assertStringContainsString('Só os 20 andamentos mais recentes', $all['observacao']);
        $this->assertStringNotContainsString('Só os 20', $one['observacao']);
    }

    public function test_atendimento_aberto_diz_quantos_registros_tem(): void
    {
        $t = $this->createTenantWithOwner();
        $c = Consultation::admin()->create(['tenantId' => $t['tenant']->id, 'subject' => 'Consulta', 'clientIds' => [], 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
        for ($i = 1; $i <= 7; $i++) {
            ConsultationNote::admin()->create(['tenantId' => $t['tenant']->id, 'consultationId' => $c->id, 'authorId' => $t['user']->id, 'occurredAt' => Carbon::now()->subHours($i), 'contentHtml' => "<p>Registro $i</p>"]);
        }
        $this->llm->script = [['text' => 'ok']];
        $t['client']->post('/captain/chat/messages', ['content' => 'Resuma', 'page' => ['path' => "/app/consultations/{$c->id}"]])->assertOk()->streamedContent();

        $this->assertStringContainsString('últimos 5 de 7 registros', (string) json_encode(end($this->llm->calls)['messages'], JSON_UNESCAPED_UNICODE));
    }
}
