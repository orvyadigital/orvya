<?php

namespace Tests\Feature;

use App\Core\Database\Cuid;
use App\Models\Contact;
use App\Models\Expense;
use App\Models\Matter;
use App\Models\MatterParty;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use PhpOffice\PhpSpreadsheet\Cell\DataType;
use PhpOffice\PhpSpreadsheet\IOFactory;
use PhpOffice\PhpSpreadsheet\Shared\Date;
use Tests\TestCase;

class ContactsTest extends TestCase
{
    private function payload(array $extra = []): array
    {
        return $extra + ['name' => 'Contato '.self::uid(), 'kind' => 'PERSON', 'isClient' => true, 'documents' => ['cpf' => '529.982.247-25'], 'phones' => [['number' => '11999999999']], 'emails' => [['address' => 'Pessoa@Teste.Local']]];
    }

    public function test_cria_lista_e_le_contato_no_formato_do_contrato(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        $created = $c->post('/contacts', $this->payload());
        $created->assertStatus(201);
        $body = $created->json();
        $this->assertSame('52998224725', $body['documents']['cpf']);
        $this->assertSame('pessoa@teste.local', $body['emails'][0]['address']);
        $this->assertSame('MOBILE_BUSINESS', $body['phones'][0]['type']);
        $this->assertNull($body['nickname']);
        $this->assertTrue($body['canEdit']);
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/', $body['createdAt']);
        $this->assertSame(25, strlen($body['id']));

        $list = $c->get('/contacts?limit=10');
        $list->assertOk();
        $this->assertSame(1, $list->json('total'));
        $this->assertSame(1, $list->json('totalAll'));
        $this->assertNull($list->json('nextCursor'));
        $this->assertSame(0, $list->json('items.0.notificationsCount'));
        $this->assertArrayNotHasKey('createdById', $list->json('items.0'));
    }

    public function test_segmentos_contam_e_filtram_pessoas_e_empresas(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        ['client' => $other] = $this->createTenantWithOwner();
        $add = static fn ($client, string $name, string $kind, bool $isClient) => $client->post('/contacts', ['name' => $name, 'kind' => $kind, 'isClient' => $isClient])->assertStatus(201)->json('id');
        $add($c, 'Ana', 'PERSON', true);
        $add($c, 'Bruno', 'PERSON', false);
        $deleted = $add($c, 'Carla', 'PERSON', false);
        $add($c, 'Delta Ltda', 'COMPANY', true);
        $add($other, 'De outro escritório', 'COMPANY', true);
        $c->delete("/contacts/$deleted");

        $this->assertSame([
            'total' => 3,
            'people' => ['total' => 2, 'clients' => 1, 'contacts' => 1],
            'companies' => ['total' => 1, 'clients' => 1, 'contacts' => 0],
        ], $c->get('/contacts/segments')->assertOk()->json());

        $names = static fn (string $query) => array_column($c->get("/contacts?$query")->assertOk()->json('items'), 'name');
        $this->assertSame(['Ana', 'Bruno'], $names('kind=PERSON'));
        $this->assertSame(['Ana'], $names('kind=PERSON&isClient=true'));
        $this->assertSame(['Delta Ltda'], $names('kind=COMPANY'));
        $c->get('/contacts?kind=OUTRO')->assertStatus(422);
    }

    public function test_inscricao_estadual_da_pessoa_juridica_e_gravada(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        $created = $c->post('/contacts', ['name' => 'Beta Comércio Ltda', 'kind' => 'COMPANY', 'documents' => ['cnpj' => '11.222.333/0001-81', 'stateRegistration' => ' 110.042.490.114 ']]);
        $created->assertStatus(201);
        $this->assertSame('110.042.490.114', $created->json('documents.stateRegistration'));
        $id = $created->json('id');
        $c->put("/contacts/$id", ['name' => 'Beta Comércio Ltda', 'kind' => 'COMPANY', 'documents' => ['cnpj' => '11222333000181', 'stateRegistration' => '']])->assertOk();
        $this->assertNull($c->get("/contacts/$id")->json('documents.stateRegistration'));
    }

    public function test_validacao_devolve_field_errors_no_envelope_unico(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        $r = $c->post('/contacts', ['kind' => 'PERSON', 'documents' => ['cpf' => '11111111111']]);
        $r->assertStatus(422);
        $this->assertSame('VALIDATION_ERROR', $r->json('error.code'));
        $this->assertSame('Revise os campos indicados', $r->json('error.message'));
        $fields = array_column($r->json('error.details.fieldErrors'), 'message', 'path');
        $this->assertSame('Obrigatório', $fields['name']);
        $this->assertSame('CPF inválido.', $fields['documents.cpf']);
        $this->assertStringStartsWith('req_', $r->json('error.requestId'));
    }

    public function test_registro_de_outro_escritorio_responde_404(): void
    {
        ['client' => $a] = $this->createTenantWithOwner();
        ['client' => $b] = $this->createTenantWithOwner();
        $id = $a->post('/contacts', $this->payload())->json('id');
        $b->get("/contacts/$id")->assertStatus(404)->assertJsonPath('error.code', 'NOT_FOUND');
        $b->put("/contacts/$id", $this->payload())->assertStatus(404);
        $this->assertSame(0, $b->get('/contacts')->json('total'));
    }

    public function test_exige_sessao_e_csrf(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        $this->call('GET', '/api/v1/contacts', [], [], [], ['HTTP_ACCEPT' => 'application/json'])->assertStatus(401)->assertJsonPath('error.code', 'UNAUTHENTICATED');
        $this->call('POST', '/api/v1/contacts', [], ['orvya_csrf' => 'a'], [], ['HTTP_ACCEPT' => 'application/json', 'HTTP_X_CSRF_TOKEN' => 'b'])->assertStatus(403)->assertJsonPath('error.code', 'CSRF_INVALID');
        $this->assertNotNull($c);
    }

    public function test_permissoes_por_perfil_e_exclusao(): void
    {
        ['client' => $owner, 'tenant' => $tenant] = $this->createTenantWithOwner();
        ['client' => $collaborator] = $this->addMember($tenant->id, 'COLLABORATOR');
        $id = $owner->post('/contacts', $this->payload())->json('id');
        $collaborator->put("/contacts/$id", $this->payload())->assertStatus(403);
        $collaborator->del("/contacts/$id")->assertStatus(403);
        $owner->del("/contacts/$id")->assertStatus(204);
        $owner->get("/contacts/$id")->assertStatus(404);
    }

    public function test_notificacoes_e_filtro_com_parametros_repetidos(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        $a = $c->post('/contacts', $this->payload())->json('id');
        $b = $c->post('/contacts', $this->payload())->json('id');
        $c->post('/contacts', $this->payload());
        $c->post("/contacts/$a/notifications", ['type' => 'BILLS', 'email' => 'Cobranca@Teste.Local'])->assertStatus(201)->assertJsonPath('email', 'cobranca@teste.local');
        $c->post("/contacts/$a/notifications", ['type' => 'BILLS', 'email' => 'cobranca@teste.local'])->assertStatus(422);
        $this->assertSame(2, $c->get("/contacts?ids=$a&ids=$b")->json('total'));
        $this->assertSame(1, $c->get('/contacts?notifications=WITH')->json('total'));
        $this->assertSame(2, $c->get('/contacts?notifications=WITHOUT')->json('total'));

        // Com o tipo junto, "sem notificação" é sem aquele aviso: quem só recebe outro também entra.
        $c->post("/contacts/$b/notifications", ['type' => 'MOVEMENTS', 'email' => 'cliente@teste.local'])->assertStatus(201);
        $this->assertSame(1, $c->get('/contacts?notifications=WITHOUT')->json('total'));
        $this->assertSame(2, $c->get('/contacts?notifications=WITHOUT&notificationType=BILLS')->json('total'));
        $this->assertSame(1, $c->get('/contacts?notifications=WITH&notificationType=BILLS')->json('total'));
        $this->assertSame(1, $c->get('/contacts?notificationType=MOVEMENTS')->json('total'));
    }

    /** O aviso manda dados do cliente para fora: só o altera quem edita o contato e vê o que ele envia. */
    public function test_notificacao_do_contato_exige_editar_e_ver_o_que_ela_envia(): void
    {
        $t = $this->createTenantWithOwner();
        $tenantId = $t['tenant']->id;
        $id = $t['client']->post('/contacts', $this->payload())->json('id');
        $url = "/contacts/$id/notifications";
        $bills = $t['client']->post($url, ['type' => 'BILLS', 'email' => 'cobranca@teste.local'])->assertStatus(201)->json('id');

        ['client' => $collaborator] = $this->addMember($tenantId, 'COLLABORATOR');
        $collaborator->post($url, ['type' => 'MOVEMENTS', 'email' => 'fora@teste.local'])->assertStatus(403);
        $collaborator->del("$url/$bills")->assertStatus(403);

        ['client' => $lawyer, 'user' => $user] = $this->addMember($tenantId, 'AUTONOMOUS_LAWYER', ['canAccessFinancial' => false]);
        Contact::admin()->where('id', $id)->update(['createdById' => $user->id]);
        $lawyer->post($url, ['type' => 'BILLS', 'email' => 'fora@teste.local'])->assertStatus(403);
        $lawyer->post($url, ['type' => 'MOVEMENTS', 'email' => 'cliente@teste.local'])->assertStatus(201);
        // Com um processo privado do cliente, que o advogado não vê, os andamentos sairiam para um endereço escolhido por ele.
        $matter = Matter::admin()->create(['tenantId' => $tenantId, 'type' => 'LAWSUIT', 'title' => 'Processo '.self::uid(), 'visibility' => 'PRIVATE', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id]);
        MatterParty::admin()->create(['tenantId' => $tenantId, 'matterId' => $matter->id, 'contactId' => $id, 'isClient' => true]);
        $lawyer->post($url, ['type' => 'HEARINGS', 'email' => 'fora@teste.local'])->assertStatus(403);
    }

    public function test_mesclagem_une_listas_e_marca_excluidos(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        $keep = $c->post('/contacts', $this->payload(['phones' => [['number' => '1111']]]))->json('id');
        $other = $c->post('/contacts', $this->payload(['phones' => [['number' => '2222']], 'nickname' => 'Apelido']))->json('id');
        $r = $c->post('/contacts/merge', ['keepId' => $keep, 'mergeIds' => [$other]]);
        $r->assertOk();
        $this->assertCount(2, $r->json('contact.phones'));
        $c->get("/contacts/$other")->assertStatus(404);
    }

    public function test_exportacao_e_importacao(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        $csv = "nome,tipo,cliente,cpf_cnpj,email,telefone\nFulano,pf,sim,52998224725,f@teste.local,1199\n,pf,,,,\nBeltrano,pf,,123,,\n";
        $r = $c->upload('/contacts/import', 'file', $csv, 'contatos.csv');
        $r->assertOk();
        $this->assertSame(1, $r->json('created'));
        $this->assertCount(2, $r->json('errors'));
        $this->assertStringContainsString('Beltrano', $r->json('rejectedCsv'));
        $x = $c->get('/contacts/export');
        $x->assertOk();
        $this->assertStringContainsString('spreadsheetml', $x->headers->get('Content-Type'));
        $this->assertStringStartsWith('PK', $x->getContent());
    }

    /** Conteúdo e formatação da planilha (cabeçalho em negrito, larguras, data como data), conferidos pela leitura do arquivo. */
    public function test_planilha_exportada_tem_cabecalho_formatos_e_valores(): void
    {
        ['client' => $c, 'tenant' => $tenant, 'user' => $user] = $this->createTenantWithOwner();
        Contact::admin()->create(['tenantId' => $tenant->id, 'kind' => 'PERSON', 'name' => 'Ana & <Cia> "Teste"', 'nickname' => '=1+1', 'isClient' => true, 'documents' => ['cpf' => '52998224725'], 'phones' => [['number' => '11999990000', 'type' => 'MOBILE_PERSONAL']], 'emails' => [['address' => 'ana@exemplo.com']], 'addresses' => [['city' => 'Santos', 'state' => 'SP']], 'createdById' => $user->id, 'createdAt' => Carbon::parse('2026-03-05T01:30:00Z')]);
        $x = $c->get('/contacts/export');
        $x->assertOk();
        $file = tempnam(sys_get_temp_dir(), 'xlsx');
        file_put_contents($file, $x->getContent());
        $book = IOFactory::load($file);
        unlink($file);
        $sheet = $book->getActiveSheet();
        $this->assertSame('Contatos', $sheet->getTitle());
        $this->assertSame('Orvya', $book->getProperties()->getCreator());
        $this->assertSame(['Nome', 'Apelido / Nome fantasia', 'Tipo', 'Perfil', 'CPF/CNPJ', 'Telefone', 'E-mail', 'Cidade/UF', 'Criado em'], $sheet->rangeToArray('A1:I1')[0]);
        $this->assertTrue($sheet->getStyle('A1')->getFont()->getBold());
        $this->assertFalse($sheet->getStyle('A2')->getFont()->getBold());
        $this->assertEquals(36, $sheet->getColumnDimension('A')->getWidth());
        $this->assertEquals(14, $sheet->getColumnDimension('I')->getWidth());
        $row = $sheet->rangeToArray('A2:H2', null, false, false)[0];
        $this->assertSame(['Ana & <Cia> "Teste"', '=1+1', 'Pessoa física', 'Cliente', '529.982.247-25', '11999990000 (Celular pessoal)', 'ana@exemplo.com', 'Santos/SP'], $row);
        $this->assertSame(DataType::TYPE_STRING, $sheet->getCell('B2')->getDataType(), 'texto iniciado por = não vira fórmula');
        $this->assertSame('dd/mm/yyyy', $sheet->getStyle('I2')->getNumberFormat()->getFormatCode());
        $this->assertSame('2026-03-04', Date::excelToDateTimeObject($sheet->getCell('I2')->getValue())->format('Y-m-d'), 'o dia é o de Brasília, às 22h30');
        $this->assertSame(2, $sheet->getHighestRow());
    }

    /** Empresa que já foi cadastrada como pessoa física guarda os dois documentos: a planilha leva o CNPJ. */
    public function test_planilha_leva_o_cnpj_da_empresa_que_tem_tambem_um_cpf(): void
    {
        ['client' => $c, 'tenant' => $tenant, 'user' => $user] = $this->createTenantWithOwner();
        Contact::admin()->create(['tenantId' => $tenant->id, 'kind' => 'COMPANY', 'name' => 'Padaria Exemplo', 'documents' => ['cpf' => '52998224725', 'cnpj' => '11222333000181'], 'createdById' => $user->id]);
        $x = $c->get('/contacts/export');
        $x->assertOk();
        $file = tempnam(sys_get_temp_dir(), 'xlsx');
        file_put_contents($file, $x->getContent());
        $sheet = IOFactory::load($file)->getActiveSheet();
        unlink($file);
        $this->assertSame(['Padaria Exemplo', '11.222.333/0001-81'], [$sheet->getCell('A2')->getValue(), $sheet->getCell('E2')->getValue()]);
    }

    /** O primeiro telefone, e-mail e endereço ficam nas colunas de sempre, que a importação reconhece; os outros vão no fim. */
    public function test_planilha_leva_todos_os_telefones_emails_e_enderecos(): void
    {
        ['client' => $c, 'tenant' => $tenant, 'user' => $user] = $this->createTenantWithOwner();
        $address = ['type' => 'BUSINESS', 'zipCode' => '11010000', 'street' => 'Rua das Flores', 'number' => '10', 'district' => 'Centro', 'complement' => null, 'city' => 'Santos', 'state' => 'SP', 'country' => 'Brasil'];
        $base = ['tenantId' => $tenant->id, 'kind' => 'PERSON', 'createdById' => $user->id];
        Contact::admin()->create($base + ['name' => 'Ana',
            'phones' => [['number' => '11999990000', 'type' => 'MOBILE_PERSONAL'], ['number' => '1133330000', 'type' => 'PHONE_BUSINESS'], ['number' => '1144440000', 'type' => 'WHATSAPP']],
            'emails' => [['address' => 'ana@exemplo.com'], ['address' => 'ana@trabalho.com']],
            'addresses' => [$address, ['street' => 'Av. Brasil', 'city' => 'Cuiabá', 'state' => 'MT'] + $address]]);
        Contact::admin()->create($base + ['name' => 'Bia', 'phones' => [['number' => '11988880000', 'type' => 'WHATSAPP']]]);
        $x = $c->get('/contacts/export');
        $x->assertOk();
        $file = tempnam(sys_get_temp_dir(), 'xlsx');
        file_put_contents($file, $x->getContent());
        $sheet = IOFactory::load($file)->getActiveSheet();
        unlink($file);
        $rows = $sheet->rangeToArray('F1:L3', null, false, false);
        $this->assertSame(['Telefone', 'E-mail', 'Cidade/UF', 'Criado em', 'Outros telefones', 'Outros e-mails', 'Endereços'], $rows[0]);
        $this->assertSame(['11999990000 (Celular pessoal)', 'ana@exemplo.com', 'Santos/SP'], array_slice($rows[1], 0, 3));
        $this->assertSame([
            '1133330000 (Telefone comercial); 1144440000 (WhatsApp)',
            'ana@trabalho.com',
            'Rua das Flores, 10, Centro, Santos/SP, CEP 11010000; Av. Brasil, 10, Centro, Cuiabá/MT, CEP 11010000',
        ], array_slice($rows[1], 4));
        $this->assertSame('11988880000 (WhatsApp)', $rows[2][0]);
        $this->assertSame(['', '', ''], array_map(strval(...), array_slice($rows[2], 4)));
    }

    /** §10.7: no teto de 20.000 contatos, a exportação não monta a planilha inteira em memória. */
    public function test_exportacao_no_teto_cabe_com_folga_na_memoria(): void
    {
        ['client' => $c, 'tenant' => $tenant, 'user' => $user] = $this->createTenantWithOwner();
        $admin = DB::connection('admin');
        $admin->statement(<<<'SQL'
            INSERT INTO "Contact" (id, "tenantId", kind, name, "isClient", emails, phones, documents, addresses, comments, "createdById", "createdAt", "updatedAt")
            SELECT 'teto'||md5(random()::text||g), ?, 'PERSON', 'Contato '||lpad(g::text, 6, '0'), g % 2 = 0,
                   jsonb_build_array(jsonb_build_object('address', 'c'||g||'@exemplo.com')),
                   jsonb_build_array(jsonb_build_object('number', '11999990000', 'type', 'MOBILE_PERSONAL'), jsonb_build_object('number', '1133330000', 'type', 'PHONE_BUSINESS')),
                   jsonb_build_object('cpf', '52998224725'),
                   jsonb_build_array(jsonb_build_object('street', repeat('Rua longa ', 10), 'city', 'São Paulo', 'state', 'SP')),
                   repeat('Observação extensa do contato. ', 20), ?, now(), now()
            FROM generate_series(1, 20000) g
            SQL, [$tenant->id, $user->id]);
        try {
            gc_collect_cycles();
            memory_reset_peak_usage();
            $base = memory_get_usage();
            $x = $c->get('/contacts/export');
            $peak = memory_get_peak_usage() - $base;
            $x->assertOk();
            $this->assertLessThan(96 * 1048576, $peak, sprintf('pico de %.0f MB', $peak / 1048576));
            $file = tempnam(sys_get_temp_dir(), 'xlsx');
            file_put_contents($file, $x->getContent());
            $zip = new \ZipArchive;
            $this->assertTrue($zip->open($file) === true);
            $xml = (string) $zip->getFromName('xl/worksheets/sheet1.xml');
            $strings = (string) $zip->getFromName('xl/sharedStrings.xml');
            $zip->close();
            unlink($file);
            $this->assertSame(20001, substr_count($xml, '<row '), 'cabeçalho e 20.000 linhas');
            $this->assertStringContainsString('Contato 000001', $strings);
            $this->assertStringContainsString('Contato 020000', $strings);
        } finally {
            $admin->table('Contact')->where('tenantId', $tenant->id)->delete();
        }
    }

    public function test_abas_paginam_sem_cortar_e_o_saldo_corre_por_todos_os_lancamentos(): void
    {
        $t = $this->createTenantWithOwner();
        $tenantId = $t['tenant']->id;
        $u = $t['user']->id;
        $lawyer = $this->addMember($tenantId, 'AUTONOMOUS_LAWYER', ['canAccessHonoraries' => true]);
        $id = $t['client']->post('/contacts', $this->payload())->json('id');
        // Os 210 mais recentes são privados: o corte antes do filtro escondia os públicos de quem não vê os privados.
        $matters = $parties = $expenses = [];
        for ($i = 1; $i <= 260; $i++) {
            $matterId = Cuid::generate();
            $matters[] = ['id' => $matterId, 'tenantId' => $tenantId, 'type' => 'CASE', 'title' => "P $i", 'recordNumber' => $i, 'responsibleId' => $u, 'createdById' => $u, 'visibility' => $i <= 210 ? 'PRIVATE' : 'PUBLIC', 'updatedAt' => Carbon::now()->subMinutes($i)->format('Y-m-d H:i:s.v')];
            $parties[] = ['tenantId' => $tenantId, 'matterId' => $matterId, 'contactId' => $id, 'isClient' => true];
        }
        Matter::insertRows($matters, 'admin');
        MatterParty::insertRows($parties, 'admin');
        for ($i = 0; $i < 310; $i++) {
            $expenses[] = ['tenantId' => $tenantId, 'kind' => $i === 0 ? 'ADVANCE' : 'CLIENT_EXPENSE', 'date' => Carbon::parse('2025-01-01')->addDays($i)->format('Y-m-d'), 'value' => $i === 0 ? '1000.00' : '0.10', 'description' => "D $i", 'clientId' => $id, 'responsibleId' => $u, 'status' => 'TO_REIMBURSE'];
        }
        Expense::insertRows($expenses, 'admin');

        $page = $lawyer['client']->get("/contacts/$id/related/matters?limit=30")->assertOk()->json();
        $this->assertSame([50, 30], [$page['total'], count($page['items'])]);
        $this->assertSame(50, $lawyer['client']->get("/contacts/$id/summary")->json('counts.matters'));
        $this->assertCount(50, $lawyer['client']->get("/contacts/$id/related/matters")->assertOk()->json());
        $this->assertSame(260, $t['client']->get("/contacts/$id/related/matters?limit=30")->json('total'));

        $page = $t['client']->get("/contacts/$id/related/expenses?limit=100&kind=CLIENT_EXPENSE")->assertOk()->json();
        $this->assertSame([309, '969.10', 'D 309'], [$page['total'], $page['items'][0]['clientBalance'], $page['items'][0]['description']]);
        $page = $t['client']->get("/contacts/$id/related/expenses?limit=100&kind=ADVANCE")->assertOk()->json();
        $this->assertSame([1, '1000.00'], [$page['total'], $page['items'][0]['clientBalance']]);
        // Lista sem paginação (clientes antigos): o saldo também parte do primeiro lançamento.
        $this->assertSame('969.10', $t['client']->get("/contacts/$id/related/expenses")->json('0.clientBalance'));
        foreach (['documents', 'consultations', 'honoraries'] as $kind) {
            $this->assertSame(['items' => [], 'nextCursor' => null, 'total' => 0], $t['client']->get("/contacts/$id/related/$kind?limit=30")->assertOk()->json());
        }
    }

    public function test_edicao_de_ficha_que_outra_pessoa_alterou_avisa_em_vez_de_sobrescrever(): void
    {
        $t = $this->createTenantWithOwner();
        $colleague = $this->addMember($t['tenant']->id, 'COORDINATOR')['client'];
        $opened = $t['client']->post('/contacts', $this->payload(['name' => 'Ana', 'profession' => 'Médica']))->json();
        $url = "/contacts/{$opened['id']}";
        // As duas pessoas abriram a mesma versão; a primeira grava.
        $colleague->put($url, $this->payload(['name' => 'Ana Lima', 'profession' => 'Dentista']), ['If-Match' => $opened['updatedAt']])->assertOk();
        $t['client']->put($url, $this->payload(['name' => 'Ana', 'nickname' => 'Aninha']), ['If-Match' => $opened['updatedAt']])
            ->assertStatus(409)->assertJsonPath('error.code', 'VERSION_CONFLICT');
        $now = $t['client']->get($url)->json();
        $this->assertSame(['Ana Lima', 'Dentista', null], [$now['name'], $now['profession'], $now['nickname']]);
        $t['client']->put($url, $this->payload(['name' => 'Ana Lima', 'nickname' => 'Aninha']), ['If-Match' => $now['updatedAt']])->assertOk();
        // Aplicativos antigos não mandam a versão e continuam gravando.
        $t['client']->put($url, $this->payload(['name' => 'Ana Lima Costa']))->assertOk();
    }
}
