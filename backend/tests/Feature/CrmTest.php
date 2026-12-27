<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\ActivityStage;
use App\Models\Comment;
use Tests\ApiClient;
use Tests\TestCase;

/** Quadro do CRM: toda atividade entra sozinha, os status são do escritório e mover segue as regras das atividades. */
class CrmTest extends TestCase
{
    use ActivitiesHelpers;

    private function task(array $who, string $title, array $extra = []): string
    {
        return $who['client']->post('/activities', $extra + $this->catalogTitle($who['client'], 'TASK', $title) + [
            'taskListId' => $this->defaultList($who['client']), 'responsibleId' => $who['user']->id, 'dueDate' => $this->addDays($this->spToday(), 5),
        ])->assertStatus(201)->json('id');
    }

    /** @return array<string, list<string>> ids das atividades por nome do status */
    private function board(ApiClient $client, string $query = ''): array
    {
        $columns = $client->get("/crm/board$query")->assertOk()->json('columns');

        return array_combine(array_map(static fn ($c) => $c['stage']['name'], $columns), array_map(static fn ($c) => array_column($c['items'], 'id'), $columns));
    }

    /** @return array<string, string> id de cada status pelo nome */
    private function stages(ApiClient $client): array
    {
        return array_column($client->get('/crm/stages')->assertOk()->json(), 'id', 'name');
    }

    public function test_quadro_nasce_com_os_status_iniciais_uma_vez_so(): void
    {
        $t = $this->createTenantWithOwner();
        $names = ['A concluir', 'Em andamento', 'Aguardando', 'Concluída', 'Cancelada'];
        $this->assertSame($names, array_keys($this->board($t['client'])));
        $this->assertSame($names, array_keys($this->stages($t['client'])));
        $this->assertSame(5, ActivityStage::admin()->where('tenantId', $t['tenant']->id)->count());
        $this->assertSame(3, ActivityStage::admin()->where('tenantId', $t['tenant']->id)->where('isDefault', true)->count());
    }

    public function test_atividade_criada_por_qualquer_caminho_entra_no_quadro(): void
    {
        $t = $this->createTenantWithOwner();
        $form = $this->task($t, 'Pelo formulário');
        // Gravada direto no banco, como fazem os workflows e as recorrências.
        $direct = Activity::admin()->create(['tenantId' => $t['tenant']->id, 'type' => 'TASK', 'title' => 'Por outro caminho', 'status' => 'OPEN', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id])->id;
        $record = Activity::admin()->create(['tenantId' => $t['tenant']->id, 'type' => 'RECORD', 'title' => 'Registro', 'status' => 'OPEN', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id])->id;

        $open = $this->board($t['client'])['A concluir'];
        $this->assertEqualsCanonicalizing([$form, $direct], $open);
        $this->assertNotContains($record, $open);
        $t['client']->get("/activities/$form")->assertOk()->assertJsonPath('stage.name', 'A concluir');
    }

    public function test_nova_atividade_pode_nascer_num_status_em_aberto(): void
    {
        $t = $this->createTenantWithOwner();
        $stages = $this->stages($t['client']);
        $id = $this->task($t, 'Já começada', ['stageId' => $stages['Em andamento']]);
        $this->assertSame([$id], $this->board($t['client'])['Em andamento']);

        $body = $this->catalogTitle($t['client'], 'TASK', 'Inválida') + ['taskListId' => $this->defaultList($t['client']), 'responsibleId' => $t['user']->id];
        $t['client']->post('/activities', $body + ['stageId' => $stages['Concluída']])->assertStatus(422);
    }

    public function test_mover_na_mesma_situacao_so_muda_o_status_e_registra_no_historico(): void
    {
        $t = $this->createTenantWithOwner();
        $stages = $this->stages($t['client']);
        $id = $this->task($t, 'Redigir petição');
        $version = Activity::admin()->findOrFail($id)->version;

        $t['client']->post("/crm/activities/$id/move", ['stageId' => $stages['Aguardando']])->assertOk()
            ->assertJsonPath('stage.name', 'Aguardando')->assertJsonPath('status', 'OPEN');
        $this->assertSame([$id], $this->board($t['client'])['Aguardando']);
        $this->assertSame($version, Activity::admin()->findOrFail($id)->version);
        $this->assertTrue(Comment::admin()->where('activityId', $id)->where('text', 'like', '%alterou o status de "A concluir" para "Aguardando"%')->exists());

        $t['client']->post("/crm/activities/$id/move", ['stageId' => $stages['A concluir']])->assertOk();
        $this->assertNull(Activity::admin()->findOrFail($id)->stageId);
    }

    public function test_concluir_e_reabrir_volta_ao_status_em_que_estava(): void
    {
        $t = $this->createTenantWithOwner();
        $stages = $this->stages($t['client']);
        $id = $this->task($t, 'Protocolar');
        $t['client']->post("/crm/activities/$id/move", ['stageId' => $stages['Em andamento']])->assertOk();

        $t['client']->post("/crm/activities/$id/move", ['stageId' => $stages['Concluída'], 'result' => 'Protocolado'])->assertOk()
            ->assertJsonPath('status', 'DONE')->assertJsonPath('completionResult', 'Protocolado');
        $this->assertSame([$id], $this->board($t['client'])['Concluída']);
        // Reaberta fora do quadro, como nos aplicativos.
        $t['client']->post("/activities/$id/reopen")->assertSuccessful();
        $this->assertSame([$id], $this->board($t['client'])['Em andamento']);
    }

    public function test_cadastro_de_status(): void
    {
        $t = $this->createTenantWithOwner();
        $this->stages($t['client']);
        $new = $t['client']->post('/crm/stages', ['name' => 'Em revisão', 'color' => 'red'])->assertStatus(201)->json('id');
        // Entra depois do último em aberto, antes das concluídas.
        $this->assertSame(['A concluir', 'Em andamento', 'Aguardando', 'Em revisão', 'Concluída', 'Cancelada'], array_keys($this->stages($t['client'])));
        $t['client']->post('/crm/stages', ['name' => 'em REVISÃO', 'color' => 'blue'])->assertStatus(422);

        $t['client']->put("/crm/stages/$new", ['name' => 'Revisão final', 'color' => 'green'])->assertOk()->assertJsonPath('name', 'Revisão final');
        $ids = array_values($this->stages($t['client']));
        $t['client']->patch('/crm/stages/reorder', ['ids' => [$new, ...array_values(array_diff($ids, [$new]))]])->assertOk();
        $this->assertSame('Revisão final', array_key_first($this->stages($t['client'])));

        $id = $this->task($t, 'Conferir', ['stageId' => $new]);
        $t['client']->del("/crm/stages/$new")->assertStatus(204);
        $this->assertSame([$id], $this->board($t['client'])['A concluir']);
        $default = $this->stages($t['client'])['A concluir'];
        $t['client']->del("/crm/stages/$default")->assertStatus(422)->assertJsonPath('error.code', 'DEFAULT_STAGE');
    }

    public function test_so_administrador_ou_coordenador_muda_os_status(): void
    {
        $t = $this->createTenantWithOwner();
        $stages = $this->stages($t['client']);
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $member['client']->get('/crm/board')->assertOk()->assertJsonPath('canManage', false);
        $member['client']->post('/crm/stages', ['name' => 'Meu status', 'color' => 'blue'])->assertStatus(403);
        $member['client']->put("/crm/stages/{$stages['Aguardando']}", ['name' => 'Outro', 'color' => 'blue'])->assertStatus(403);
        $member['client']->del("/crm/stages/{$stages['Aguardando']}")->assertStatus(403);
    }

    public function test_status_e_atividades_nao_passam_de_um_escritorio_a_outro(): void
    {
        $a = $this->createTenantWithOwner();
        $b = $this->createTenantWithOwner();
        $id = $this->task($a, 'Do escritório A');
        $foreign = $this->stages($b['client'])['Aguardando'];
        $this->assertSame([], array_merge(...array_values($this->board($b['client']))));
        $a['client']->post("/crm/activities/$id/move", ['stageId' => $foreign])->assertStatus(404);
        $b['client']->post("/crm/activities/$id/move", ['stageId' => $foreign])->assertStatus(404);
        $a['client']->put("/crm/stages/$foreign", ['name' => 'Invadido', 'color' => 'red'])->assertStatus(404);
    }

    public function test_filtros_e_paginacao_da_coluna(): void
    {
        $t = $this->createTenantWithOwner();
        $today = $this->spToday();
        $late = $this->task($t, 'Atrasada', ['dueDate' => $this->addDays($today, -2)]);
        $now = $this->task($t, 'De hoje', ['dueDate' => $today]);
        $next = $this->task($t, 'Futura', ['dueDate' => $this->addDays($today, 3)]);

        // Em aberto: a data mais próxima primeiro.
        $this->assertSame([$late, $now, $next], $this->board($t['client'])['A concluir']);
        $this->assertSame([$late], $this->board($t['client'], '?due=OVERDUE')['A concluir']);
        $this->assertSame([$now], $this->board($t['client'], '?due=TODAY')['A concluir']);
        $this->assertSame([$next], $this->board($t['client'], '?due=UPCOMING')['A concluir']);

        $column = $t['client']->get('/crm/board?limit=2')->assertOk()->json('columns.0');
        $this->assertSame(3, $column['total']);
        $this->assertSame([$late, $now], array_column($column['items'], 'id'));
        $page = $t['client']->get("/crm/stages/{$column['stage']['id']}/activities?limit=2&cursor={$column['nextCursor']}")->assertOk()->json();
        $this->assertSame([$next], array_column($page['items'], 'id'));
        $this->assertNull($page['nextCursor']);
    }
}
