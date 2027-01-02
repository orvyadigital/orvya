<?php

namespace Tests\Feature;

use App\Models\OdsignEnvelope;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\ApiClient;
use Tests\TestCase;

/** Envio do envelope ao ODSign: o que a pessoa lê quando a criação falha (repetir pode duplicar o contrato). */
class Lote04D2EnvioTest extends TestCase
{
    private OdsignFake $fake;

    protected function setUp(): void
    {
        parent::setUp();
        $this->fake = new OdsignFake;
        $this->fake->install();
    }

    private function connected(): ApiClient
    {
        $o = $this->createTenantWithOwner();
        $start = $o['client']->post('/odsign/oauth/start', ['mode' => 'connect'])->assertOk();
        $o['client']->get('/odsign/oauth/callback?'.http_build_query($this->fake->authorize($start->json('authorizeUrl'))));

        return $o['client'];
    }

    private function create(ApiClient $client, bool $send = true): TestResponse
    {
        return $client->upload('/odsign/envelopes', 'files', "%PDF-1.7\n%%EOF", 'contrato.pdf', ['payload' => json_encode([
            'subject' => 'Contrato '.self::uid(), 'message' => null, 'signingOrder' => false, 'send' => $send, 'documents' => ['upload:0'],
            'recipients' => [['name' => 'Maria Souza', 'email' => 'maria@exemplo.com.br', 'type' => 'signer', 'channel' => 'email', 'authMethods' => ['link']]],
        ])]);
    }

    public function test_criacao_de_resultado_incerto_manda_conferir_a_lista_antes_de_repetir(): void
    {
        $client = $this->connected();
        foreach ([500, 502, 503, 504, 408] as $status) {
            $this->fake->failNext['POST /envelopes'] = ['status' => $status, 'body' => ['message' => 'Server Error']];
            $res = $this->create($client)->assertStatus(504)->assertJsonPath('error.code', 'ODSIGN_TIMEOUT');
            $this->assertStringContainsString('pode ter sido criado: atualize a lista antes de enviar de novo', $res->json('error.message'), (string) $status);
        }
        // Sucesso sem os dados do envelope: a criação provavelmente aconteceu.
        foreach ([[200, '<html>ok</html>'], [201, ''], [202, ['message' => 'Accepted']], [201, ['data' => ['subject' => 'Contrato']]]] as [$status, $body]) {
            $this->fake->failNext['POST /envelopes'] = ['status' => $status, 'body' => $body];
            $res = $this->create($client)->assertStatus(504)->assertJsonPath('error.code', 'ODSIGN_TIMEOUT');
            $this->assertStringContainsString('pode ter sido criado: atualize a lista antes de enviar de novo', $res->json('error.message'), (string) $status);
        }
        $this->create($client)->assertCreated();
    }

    public function test_criacao_recusada_diz_que_foi_recusada_e_nao_manda_repetir(): void
    {
        $client = $this->connected();
        foreach ([400, 409, 415] as $status) {
            $this->fake->failNext['POST /envelopes'] = ['status' => $status, 'body' => ['message' => 'O arquivo está protegido por senha.']];
            $this->create($client)->assertStatus(422)->assertJsonPath('error.code', 'ODSIGN_REJECTED')
                ->assertJsonPath('error.message', 'O ODSign recusou o envio: O arquivo está protegido por senha.');
        }
        // Sem explicação do ODSign (a resposta pode ser uma página do servidor deles).
        $this->fake->failNext['POST /envelopes'] = ['status' => 400, 'body' => '<html>400 Bad Request</html>'];
        $this->create($client)->assertStatus(422)
            ->assertJsonPath('error.message', 'O ODSign recusou o envio. Confira os documentos e os destinatários antes de enviar de novo.');

        $this->fake->failNext['POST /envelopes'] = ['status' => 413, 'body' => '<html>413 Request Entity Too Large</html>'];
        $this->create($client)->assertStatus(422)->assertJsonPath('error.code', 'ODSIGN_REJECTED')
            ->assertJsonPath('error.message', 'O ODSign recusou o envio porque os arquivos são grandes demais. Reduza os arquivos ou divida-os em mais de um envelope.')
            ->assertJsonPath('error.details.fieldErrors.0.path', 'documents');
    }

    public function test_as_outras_acoes_continuam_podendo_ser_repetidas(): void
    {
        $client = $this->connected();
        $envelope = $this->create($client)->assertCreated();
        $this->fake->failNext['POST /envelopes/'.$envelope->json('odsignId').'/resend'] = ['status' => 502];
        $client->post('/odsign/envelopes/'.$envelope->json('id').'/resend')->assertStatus(502)->assertJsonPath('error.code', 'ODSIGN_UNAVAILABLE');
        $client->post('/odsign/envelopes/'.$envelope->json('id').'/resend')->assertOk();
    }

    public function test_acao_sem_resposta_manda_conferir_a_situacao_antes_de_repetir(): void
    {
        $client = $this->connected();
        foreach (['send' => [], 'resend' => [], 'void' => ['reason' => 'Valor errado']] as $action => $body) {
            $envelope = $this->create($client, send: $action !== 'send')->assertCreated();
            $this->fake->failNext['POST /envelopes/'.$envelope->json('odsignId').'/'.$action] = ['status' => 504];
            $res = $client->post('/odsign/envelopes/'.$envelope->json('id').'/'.$action, $body)->assertStatus(502)->assertJsonPath('error.code', 'ODSIGN_UNAVAILABLE');
            $this->assertStringContainsString('pode ter sido atendido: confira a situação do envelope antes de repetir', $res->json('error.message'), $action);
        }
    }

    public function test_um_envio_por_vez_no_mesmo_envelope_e_a_trava_se_solta_no_erro(): void
    {
        $client = $this->connected();
        foreach (['send', 'resend'] as $action) {
            $envelope = $this->create($client, send: $action === 'resend')->assertCreated();
            $path = '/envelopes/'.$envelope->json('odsignId')."/$action";
            $request = static fn () => $client->post('/odsign/envelopes/'.$envelope->json('id')."/$action");
            // Sem resposta do ODSign, a trava se solta: a próxima tentativa chega a ele.
            $this->fake->failNext["POST $path"] = ['status' => 504];
            $request()->assertStatus(502);

            // O segundo pedido (outra aba, outra pessoa ou o app) chega enquanto o ODSign responde ao primeiro.
            [$second, $done] = [null, false];
            Http::globalRequestMiddleware(static function ($outgoing) use ($path, $request, &$second, &$done) {
                if (! $done && str_ends_with($outgoing->getUri()->getPath(), $path)) {
                    $done = true;
                    $second = $request();
                }

                return $outgoing;
            });
            $request()->assertOk();
            $this->assertSame([409, 'ODSIGN_ENVELOPE_BUSY'], [$second?->status(), $second?->json('error.code')], $action);
            // A tentativa sem resposta e a que valeu: a do mesmo instante não chegou ao ODSign.
            $this->assertCount(2, array_filter($this->fake->requests, static fn ($r) => $r['path'] === $path), $action);
        }
    }

    public function test_so_sai_o_que_no_odsign_ainda_e_rascunho(): void
    {
        $client = $this->connected();
        $envelope = $this->create($client, send: false)->assertCreated();
        // Enviado e posto em correção pelo app do ODSign, com o evento por chegar: o espelho ainda diz rascunho.
        $this->fake->envelopes[$envelope->json('odsignId')]['status'] = 'correct';
        $client->post('/odsign/envelopes/'.$envelope->json('id').'/send')->assertStatus(422)
            ->assertJsonPath('error.code', 'ODSIGN_VALIDATION')->assertJsonPath('error.message', 'Este envelope já foi enviado.');
        $this->assertNull($this->fake->last('POST', '/envelopes/'.$envelope->json('odsignId').'/send'));
        $this->assertSame('correct', OdsignEnvelope::admin()->findOrFail($envelope->json('id'))->status);
    }
}
