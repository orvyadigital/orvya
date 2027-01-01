<?php

namespace Tests\Feature;

use App\Models\Contact;
use App\Models\Matter;
use App\Models\User;
use Tests\TestCase;

/** Primeiros passos (docs/modulos/primeiros-passos.md): cada passo lê a situação de verdade. */
class FirstStepsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        config(['orvya.google_drive.client_id' => 'cliente', 'orvya.google_drive.client_secret' => 'segredo', 'orvya.google_drive.api_key' => 'chave', 'orvya.google_drive.project_number' => '123456']);
    }

    /** @return array<string, bool> os passos da página, por chave */
    private function page(array $t): array
    {
        $groups = $t['client']->get('/first-steps/page')->assertOk()->json('groups');

        return collect($groups)->flatMap(fn (array $g) => $g['steps'])->pluck('done', 'key')->all();
    }

    private function matter(array $t): Matter
    {
        return Matter::admin()->create(['tenantId' => $t['tenant']->id, 'type' => 'LAWSUIT', 'title' => 'Processo', 'instance' => 'FIRST', 'responsibleId' => $t['user']->id, 'createdById' => $t['user']->id, 'visibility' => 'PUBLIC']);
    }

    public function test_conta_nova_abre_na_pagina_ate_o_primeiro_passo(): void
    {
        $t = $this->createTenantWithOwner();
        $start = $t['client']->get('/first-steps')->assertOk()->json();
        $this->assertTrue($start['opens']);
        $this->assertSame(0, $start['card']['done']);
        $this->assertCount(3, $start['card']['steps']);

        // O celular pode vir do cadastro: marca o passo, e o app continua abrindo na página.
        $t = $this->createTenantWithOwner();
        User::admin()->where('id', $t['user']->id)->update(['phone' => '+5541999990000']);
        $phone = $t['client']->get('/first-steps')->assertOk()->json();
        $this->assertTrue($phone['opens']);
        $this->assertSame(1, $phone['card']['done']);

        $this->matter($t);
        $matter = $t['client']->get('/first-steps')->assertOk()->json();
        $this->assertFalse($matter['opens']);
        $this->assertSame(2, $matter['card']['done']);
        // O último feito, com data conhecida, e os próximos.
        $this->assertSame(['key' => 'matters', 'done' => true], $matter['card']['steps'][0]);
        $this->assertFalse($matter['card']['steps'][1]['done']);
    }

    public function test_cada_passo_le_a_situacao_e_o_excluido_nao_conta(): void
    {
        $t = $this->createTenantWithOwner();
        $before = $this->page($t);
        $this->assertFalse($before['matters']);
        $this->assertFalse($before['contacts']);
        $this->assertFalse($before['activity']);
        $this->assertFalse($before['google-drive']);
        $this->assertFalse($before['team']);

        $matter = $this->matter($t);
        Contact::admin()->create(['tenantId' => $t['tenant']->id, 'kind' => 'PERSON', 'name' => 'Cliente', 'createdById' => $t['user']->id]);
        $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $after = $this->page($t);
        $this->assertTrue($after['matters']);
        $this->assertTrue($after['contacts']);
        $this->assertTrue($after['team']);
        $this->assertFalse($after['activity']);

        Matter::admin()->where('id', $matter->id)->update(['deletedAt' => now()]);
        $this->assertFalse($this->page($t)['matters']);
    }

    public function test_a_equipe_nao_ve_o_que_e_do_administrador(): void
    {
        $t = $this->createTenantWithOwner();
        $member = $this->addMember($t['tenant']->id, 'AUTONOMOUS_LAWYER');
        $steps = $this->page($member);
        $this->assertArrayHasKey('contacts', $steps);
        foreach (['whatsapp', 'odsign', 'charges', 'team'] as $key) {
            $this->assertArrayNotHasKey($key, $steps);
        }
    }

    public function test_a_nuvem_desligada_na_plataforma_nao_aparece(): void
    {
        config(['orvya.google_drive.client_id' => null]);
        $this->assertArrayNotHasKey('google-drive', $this->page($this->createTenantWithOwner()));
    }

    public function test_um_escritorio_nao_marca_os_passos_do_outro(): void
    {
        $this->matter($this->createTenantWithOwner());
        $this->assertFalse($this->page($this->createTenantWithOwner())['matters']);
    }
}
