<?php

namespace Tests\Feature;

use Tests\TestCase;

class IcalTest extends TestCase
{
    use ActivitiesHelpers;

    public function test_publico_por_token_com_vevent_de_eventos_audiencias_e_prazos(): void
    {
        ['client' => $c, 'user' => $user] = $this->createTenantWithOwner();
        $pref = $this->userPreferences($user->id);
        $d = $this->addDays($this->spToday(), 3);
        $list = $this->defaultList($c);
        $c->post('/activities', $this->catalogTitle($c, 'EVENT', 'Reunião; com, vírgula') + ['startAt' => "{$d}T13:00:00.000Z", 'endAt' => "{$d}T14:00:00.000Z", 'responsibleId' => $user->id, 'location' => "Sala 1\rURL:https://evil.example"])->assertStatus(201);
        $c->post('/activities', $this->catalogTitle($c, 'DEADLINE', 'Prazo de recurso') + ['dueDate' => $d, 'responsibleId' => $user->id])->assertStatus(201);
        $c->post('/activities', $this->catalogTitle($c, 'TASK', 'Tarefa interna') + ['taskListId' => $list, 'dueDate' => $d, 'responsibleId' => $user->id])->assertStatus(201);

        $r = $this->call('GET', "/api/v1/ical/{$pref->icalToken}.ics");
        $r->assertStatus(200);
        $this->assertStringContainsString('text/calendar', $r->headers->get('Content-Type'));
        $this->assertSame('inline; filename="orvya.ics"', $r->headers->get('Content-Disposition'));
        $text = $r->getContent();
        $this->assertStringStartsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n", $text);
        $this->assertStringEndsWith("END:VCALENDAR\r\n", $text);
        $this->assertSame(2, substr_count($text, 'BEGIN:VEVENT'));
        $compact = str_replace('-', '', $d);
        $this->assertStringContainsString("DTSTART:{$compact}T130000Z", $text);
        $this->assertStringContainsString("DTSTART;VALUE=DATE:$compact", $text);
        $this->assertStringContainsString('SUMMARY:[Evento] Reunião\\; com\\, vírgula', $text);
        $this->assertStringNotContainsString('Tarefa interna', $text);
        // CR isolado não pode abrir uma propriedade nova no feed.
        $this->assertStringContainsString('LOCATION:Sala 1\\nURL:https://evil.example', $text);
        $this->assertDoesNotMatchRegularExpression('/\rURL:https:\/\/evil/', $text);
        foreach (explode("\r\n", $text) as $line) {
            $this->assertLessThanOrEqual(75, strlen($line));
        }
    }

    public function test_evento_de_varios_dias_vai_do_primeiro_ao_ultimo(): void
    {
        ['client' => $c, 'user' => $user] = $this->createTenantWithOwner();
        $pref = $this->userPreferences($user->id);
        $today = $this->spToday();
        $day = fn (int $days) => $this->addDays($today, $days);
        $create = fn (string $title, array $when) => $c->post('/activities', $this->catalogTitle($c, 'EVENT', $title) + $when + ['responsibleId' => $user->id])->assertStatus(201);
        $create('Férias', ['allDay' => true, 'startAt' => "{$day(3)}T03:00:00.000Z", 'endAt' => "{$day(7)}T03:00:00.000Z"]);
        $create('Recesso', ['allDay' => true, 'startAt' => "{$day(3)}T03:00:00.000Z", 'endAt' => "{$day(3)}T03:00:00.000Z"]);
        // Até as 23h do quinto dia em Brasília, que em UTC já é o sexto.
        $create('Congresso', ['startAt' => "{$day(3)}T21:00:00.000Z", 'endAt' => "{$day(6)}T02:00:00.000Z"]);
        // Começou antes dos 90 dias que o feed alcança e ainda não terminou; a outra já acabou.
        $create('Licença', ['allDay' => true, 'startAt' => "{$day(-120)}T03:00:00.000Z", 'endAt' => "{$day(1)}T03:00:00.000Z"]);
        $create('Licença encerrada', ['allDay' => true, 'startAt' => "{$day(-120)}T03:00:00.000Z", 'endAt' => "{$day(-110)}T03:00:00.000Z"]);

        $text = $this->call('GET', "/api/v1/ical/{$pref->icalToken}.ics")->getContent();
        $date = static fn (int $days) => str_replace('-', '', $day($days));
        // O fim do dia inteiro é exclusivo: o dia seguinte ao último.
        foreach (['Férias' => [3, 8], 'Recesso' => [3, 4], 'Licença' => [-120, 2]] as $title => [$from, $to]) {
            $this->assertStringContainsString("DTSTART;VALUE=DATE:{$date($from)}\r\nDTEND;VALUE=DATE:{$date($to)}\r\nSUMMARY:[Evento] $title\r\n", $text);
        }
        $this->assertStringContainsString("DTSTART:{$date(3)}T210000Z\r\nDTEND:{$date(6)}T020000Z\r\nSUMMARY:[Evento] Congresso\r\n", $text);
        $this->assertStringNotContainsString('Licença encerrada', $text);
    }

    public function test_token_invalido_responde_404(): void
    {
        $this->call('GET', '/api/v1/ical/token-invalido.ics')->assertStatus(404);
    }

    public function test_titulos_longos_sao_dobrados_em_75_octetos(): void
    {
        ['client' => $c, 'user' => $user] = $this->createTenantWithOwner();
        $pref = $this->userPreferences($user->id);
        $d = $this->addDays($this->spToday(), 3);
        $title = str_repeat('Título acentuado ação ', 12);
        $c->post('/activities', $this->catalogTitle($c, 'DEADLINE', $title) + ['dueDate' => $d, 'responsibleId' => $user->id])->assertStatus(201);
        $text = $this->call('GET', "/api/v1/ical/{$pref->icalToken}.ics")->getContent();
        foreach (explode("\r\n", $text) as $line) {
            $this->assertLessThanOrEqual(75, strlen($line));
            $this->assertTrue(mb_check_encoding($line, 'UTF-8'));
        }
        $this->assertStringContainsString("\r\n ", $text);
    }
}
