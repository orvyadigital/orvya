<?php

namespace Tests\Feature;

use App\Models\Consultation;
use App\Models\ConsultationNote;
use App\Models\Contact;
use App\Models\OdsignEnvelope;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** Visão geral do contato: linha do tempo, última interação, contato na atividade e conversas do processo. */
class ContactTimelineTest extends TestCase
{
    use ActivitiesHelpers;
    use WhatsAppFixtures;

    private function contact(array $t, string $name, array $extra = []): Contact
    {
        return Contact::admin()->create($extra + ['tenantId' => $t['tenant']->id, 'name' => $name, 'kind' => 'PERSON', 'isClient' => true, 'createdById' => $t['user']->id]);
    }

    private function note(array $t, Contact $contact, string $text, Carbon $at): Consultation
    {
        $c = Consultation::admin()->create(['tenantId' => $t['tenant']->id, 'subject' => 'Consulta inicial', 'clientIds' => [$contact->id], 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id, 'lastNoteAt' => $at]);
        ConsultationNote::admin()->create(['tenantId' => $t['tenant']->id, 'consultationId' => $c->id, 'contentHtml' => "<p>$text</p>", 'authorId' => $t['user']->id, 'occurredAt' => $at]);

        return $c;
    }

    public function test_a_sessao_anuncia_a_visao_geral(): void
    {
        ['client' => $c] = $this->createTenantWithOwner();
        $this->assertTrue($c->get('/auth/me')->json('features.contactOverview'));
    }

    public function test_atividade_ligada_ao_contato_aparece_na_previa_e_no_filtro_e_recusa_contato_alheio(): void
    {
        $t = $this->createTenantWithOwner();
        $c = $t['client'];
        $contact = $this->contact($t, 'Ana Souza');
        $body = $this->catalogTitle($c, 'TASK', 'Ligar para a cliente') + ['taskListId' => $this->defaultList($c), 'responsibleId' => $t['user']->id];
        $id = $c->post('/activities', $body + ['contactId' => $contact->id])->assertStatus(201)->json('id');
        $c->post('/activities', $body)->assertStatus(201);

        $this->assertSame(['id' => $contact->id, 'name' => 'Ana Souza'], $c->get("/activities/$id")->json('contact'));
        $this->assertSame([$id], array_column($c->get('/activities?contactId='.$contact->id)->json('items'), 'id'));
        $peek = $c->get("/contacts/{$contact->id}/peek")->assertOk();
        $this->assertSame(1, $peek->json('activities.total'));
        $this->assertSame($id, $peek->json('activities.items.0.id'));

        $other = $this->createTenantWithOwner();
        $c->post('/activities', $body + ['contactId' => $this->contact($other, 'De fora')->id])->assertStatus(422);
    }

    public function test_linha_do_tempo_reune_os_modulos_e_filtra_pagina_e_pesquisa(): void
    {
        $t = $this->office();
        $this->platform();
        $c = $t['client'];
        $contact = $this->contact($t, 'Ana Souza');
        $conversation = $this->conversation($this->number($t), body: 'Recebi a intimação');
        $conversation->update(['contactId' => $contact->id]);
        $this->note($t, $contact, 'Trouxe os documentos', Carbon::now()->subDays(3));
        OdsignEnvelope::admin()->create(['tenantId' => $t['tenant']->id, 'odsignId' => self::uid(), 'subject' => 'Procuração', 'status' => 'sent', 'contactId' => $contact->id, 'sentAt' => Carbon::now()->subDays(2)]);
        $url = "/contacts/{$contact->id}/timeline";

        $all = $c->get($url)->assertOk();
        $this->assertSame(['WHATSAPP', 'SIGNATURE', 'NOTE'], array_column($all->json('items'), 'kind'));
        $this->assertSame('Recebi a intimação', $all->json('items.0.text'));
        $this->assertSame($conversation->id, $all->json('items.0.targetId'));
        $this->assertSame('Trouxe os documentos', $all->json('items.2.text'));

        $this->assertSame(['NOTE'], array_column($c->get("$url?types=NOTE")->json('items'), 'kind'));
        $this->assertSame(['SIGNATURE'], array_column($c->get("$url?q=procuracao")->json('items'), 'kind'));
        $first = $c->get("$url?limit=2");
        $this->assertCount(2, $first->json('items'));
        $this->assertSame(['NOTE'], array_column($c->get("$url?limit=2&cursor=".$first->json('nextCursor'))->json('items'), 'kind'));

        $other = $this->createTenantWithOwner();
        $other['client']->get($url)->assertStatus(404);
    }

    public function test_sem_acesso_ao_financeiro_a_linha_do_tempo_nao_mostra_cobrancas(): void
    {
        $t = $this->createTenantWithOwner();
        $member = $this->addMember($t['tenant']->id, 'COLLABORATOR', ['canAccessFinancial' => false]);
        $contact = $this->contact($t, 'Ana Souza');
        $this->assertContains('CHARGE', $t['client']->get("/contacts/{$contact->id}/timeline")->json('types'));
        $this->assertNotContains('CHARGE', $member['client']->get("/contacts/{$contact->id}/timeline")->json('types'));
    }

    public function test_lista_ordena_e_filtra_pela_ultima_interacao(): void
    {
        $t = $this->createTenantWithOwner();
        $c = $t['client'];
        $recent = $this->contact($t, 'Bruno');
        $old = $this->contact($t, 'Carla');
        $never = $this->contact($t, 'Ana');
        $this->note($t, $recent, 'Ligou ontem', Carbon::now()->subDay());
        $this->note($t, $old, 'Primeira conversa', Carbon::now()->subDays(100));
        $names = static fn (string $query) => array_column($c->get("/contacts?$query")->assertOk()->json('items'), 'name');

        $this->assertSame(['Ana', 'Bruno', 'Carla'], $names(''));
        $this->assertSame(['Carla', 'Bruno', 'Ana'], $names('sort=name:desc'));
        $this->assertSame(['Bruno', 'Carla', 'Ana'], $names('sort=lastInteractionAt:desc'));
        $this->assertSame(['Carla', 'Bruno', 'Ana'], $names('sort=lastInteractionAt:asc'));
        $this->assertSame(['Ana', 'Carla'], $names('noInteraction=90'));
        $this->assertSame(['Ana'], $names('noInteraction=EVER'));
        $rows = array_column($c->get('/contacts')->json('items'), 'lastInteractionAt', 'id');
        $this->assertNull($rows[$never->id]);
        $this->assertNotNull($rows[$recent->id]);
        // A ficha diz a mesma data da lista.
        $this->assertSame($rows[$recent->id], $c->get("/contacts/{$recent->id}")->assertOk()->json('lastInteractionAt'));
        $this->assertNull($c->get("/contacts/{$never->id}")->assertOk()->json('lastInteractionAt'));
    }

    public function test_conversas_do_processo(): void
    {
        $t = $this->office();
        $this->platform();
        $number = $this->number($t);
        $matter = $this->newMatter($t['tenant']->id, $t['user']->id);
        $linked = $this->conversation($number);
        $linked->update(['matterId' => $matter->id, 'status' => 'CLOSED']);
        $this->conversation($number, '5511911112222');
        $this->assertSame([$linked->id], array_column($t['client']->get('/whatsapp/conversations?box=ANY&matterId='.$matter->id)->assertOk()->json('items'), 'id'));
    }
}
