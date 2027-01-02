<?php

namespace Tests\Feature;

use App\Models\Activity;
use App\Models\Alert;
use App\Models\Consultation;
use App\Models\Document;
use App\Models\Matter;
use App\Models\Movement;
use App\Models\Team;
use App\Models\TeamMember;
use App\Modules\Alerts\AlertsService;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Caixa de avisos: o aviso de uma atividade, de um documento ou de um atendimento some de quem deixou de ver o registro
 * (o processo ficou privado ou passou a outra equipe) e volta quando o acesso volta.
 */
class AlertsRecordScopeTest extends TestCase
{
    public function test_aviso_some_da_caixa_de_quem_deixou_de_ver_o_registro(): void
    {
        $t = $this->createTenantWithOwner();
        $tenantId = $t['tenant']->id;
        $owner = $t['user'];
        ['client' => $client, 'user' => $member] = $this->addMember($tenantId, 'SUPERVISED_LAWYER');
        $matter = Matter::admin()->create(['tenantId' => $tenantId, 'type' => 'LAWSUIT', 'title' => 'Processo '.self::uid(), 'visibility' => 'PUBLIC', 'responsibleId' => $owner->id, 'createdById' => $owner->id]);
        $activity = Activity::admin()->create(['tenantId' => $tenantId, 'type' => 'TASK', 'title' => 'Petição', 'dueDate' => Carbon::today(), 'matterId' => $matter->id, 'responsibleId' => $member->id, 'createdById' => $owner->id]);
        $doc = Document::admin()->create(['tenantId' => $tenantId, 'kind' => 'LINK', 'description' => 'Procuração', 'url' => 'https://exemplo.com.br/doc', 'matterId' => $matter->id, 'responsibleId' => $member->id, 'createdById' => $owner->id]);
        $consultation = Consultation::admin()->create(['tenantId' => $tenantId, 'subject' => 'Inventário', 'matterId' => $matter->id, 'responsibleId' => $member->id, 'createdById' => $owner->id]);
        $alerts = app(AlertsService::class);
        $alerts->notify($member->id, ['tenantId' => $tenantId, 'category' => 'TASK', 'title' => 'Tarefa: Petição', 'activityId' => $activity->id]);
        $alerts->notify($member->id, ['tenantId' => $tenantId, 'category' => 'CUSTOMER_PORTAL', 'title' => 'Cliente baixou: Procuração', 'documentId' => $doc->id]);
        $alerts->notify($member->id, ['tenantId' => $tenantId, 'category' => 'OTHER', 'title' => 'Aguardando: Inventário', 'consultationId' => $consultation->id]);
        $alerts->notify($member->id, ['tenantId' => $tenantId, 'category' => 'OTHER', 'title' => 'Aviso geral']);
        $saved = Alert::admin()->where('userId', $member->id)->get()->keyBy('title');
        $this->assertSame($activity->id, $saved['Tarefa: Petição']->activityId);
        $this->assertSame($doc->id, $saved['Cliente baixou: Procuração']->documentId);
        $this->assertSame($consultation->id, $saved['Aguardando: Inventário']->consultationId);

        $titles = fn () => collect($client->get('/alerts?limit=50')->assertOk()->json('items'))->pluck('title')->sort()->values()->all();
        $this->assertSame(['Aguardando: Inventário', 'Aviso geral', 'Cliente baixou: Procuração', 'Tarefa: Petição'], $titles());
        $this->assertSame(4, $client->get('/alerts/counts')->assertOk()->json('unread'));

        // O processo fica privado do titular: os avisos dos registros dele somem da lista, da contagem e do detalhe.
        Matter::admin()->where('id', $matter->id)->update(['visibility' => 'PRIVATE']);
        $this->assertSame(['Aviso geral'], $titles());
        $this->assertSame(1, $client->get('/alerts/counts')->assertOk()->json('unread'));
        foreach (['Tarefa: Petição', 'Cliente baixou: Procuração', 'Aguardando: Inventário'] as $title) {
            $client->get("/alerts/{$saved[$title]->id}")->assertStatus(404);
            $client->post("/alerts/{$saved[$title]->id}/read")->assertStatus(404);
        }
        // "Marcar todas como lidas" também não alcança os avisos escondidos.
        $client->post('/alerts/read-all', [])->assertOk()->assertJsonPath('updated', 1);
        $this->assertSame(3, Alert::admin()->where('userId', $member->id)->whereNull('readAt')->count());

        // O acesso volta: os avisos também.
        Matter::admin()->where('id', $matter->id)->update(['visibility' => 'PUBLIC']);
        $this->assertSame(['Aguardando: Inventário', 'Aviso geral', 'Cliente baixou: Procuração', 'Tarefa: Petição'], $titles());
        $client->get("/alerts/{$saved['Cliente baixou: Procuração']->id}")->assertOk();
    }

    /** Os avisos não são apagados: o que o sino manda ao banco não pode crescer com eles. */
    public function test_consulta_do_sino_nao_cresce_com_o_historico(): void
    {
        ['client' => $client, 'user' => $user, 'tenant' => $tenant] = $this->createTenantWithOwner();
        $largest = 0;
        DB::listen(static function (QueryExecuted $query) use (&$largest) {
            $largest = max($largest, count($query->bindings));
        });
        $values = static function (int $unread) use ($client, &$largest): int {
            $largest = 0;
            $client->get('/alerts/counts')->assertOk()->assertJsonPath('unread', $unread);

            return $largest;
        };
        $add = static function (int $count) use ($tenant, $user): void {
            for ($i = 0; $i < $count; $i++) {
                $activity = Activity::admin()->create(['tenantId' => $tenant->id, 'type' => 'TASK', 'title' => "Tarefa $i", 'responsibleId' => $user->id, 'createdById' => $user->id]);
                Alert::admin()->create(['tenantId' => $tenant->id, 'userId' => $user->id, 'category' => 'TASK', 'title' => "Tarefa $i", 'activityId' => $activity->id]);
            }
        };
        $add(1);
        $one = $values(1);
        $add(30);
        $this->assertSame($one, $values(31));
    }

    /** Processo restrito a uma equipe e sob a responsabilidade de outra: as duas dão acesso, e quem está em qualquer uma é avisado. */
    public function test_equipe_responsavel_recebe_o_aviso_do_processo_restrito_a_outra_equipe(): void
    {
        $t = $this->createTenantWithOwner();
        $tenantId = $t['tenant']->id;
        [$sees, $leads] = array_map(fn (string $name) => Team::admin()->create(['tenantId' => $tenantId, 'name' => $name.' '.self::uid()]), ['Visibilidade', 'Responsável']);
        $people = [];
        foreach (['visibilidade' => $sees, 'responsavel' => $leads, 'nenhuma' => null] as $key => $team) {
            $people[$key] = $this->addMember($tenantId, 'SUPERVISED_LAWYER')['user'];
            $team && TeamMember::admin()->create(['tenantId' => $tenantId, 'teamId' => $team->id, 'userId' => $people[$key]->id]);
        }
        $matter = Matter::admin()->create(['tenantId' => $tenantId, 'type' => 'LAWSUIT', 'title' => 'Processo '.self::uid(), 'visibility' => 'TEAM', 'teamId' => $sees->id, 'responsibleTeamId' => $leads->id, 'createdById' => $t['user']->id]);
        $movement = Movement::admin()->create(['tenantId' => $tenantId, 'matterId' => $matter->id, 'source' => 'MANUAL', 'occurredAt' => Carbon::now(), 'contentHtml' => '<p>Sentença publicada.</p>']);
        app(AlertsService::class)->notify(array_column($people, 'id'), ['tenantId' => $tenantId, 'category' => 'MOVEMENT', 'title' => 'Andamento novo', 'movement' => ['matterId' => $matter->id, 'movementIds' => [$movement->id]]]);

        $told = Alert::admin()->where('tenantId', $tenantId)->where('category', 'MOVEMENT')->pluck('userId')->all();
        $this->assertEqualsCanonicalizing([$people['visibilidade']->id, $people['responsavel']->id], $told);
    }
}
