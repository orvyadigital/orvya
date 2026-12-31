<?php

namespace Tests\Feature;

use App\Modules\Drive\DriveClient;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Janela de escolha do Google Drive (docs/modulos/google-drive.md). */
class DriveBrowseTest extends TestCase
{
    public function test_a_pasta_vem_paginada_sem_o_que_o_orvya_nao_traz(): void
    {
        Http::fake(['*' => Http::response(['nextPageToken' => 'mais', 'files' => [
            ['id' => 'a', 'name' => 'Petição', 'mimeType' => 'application/vnd.google-apps.document'],
            ['id' => 'b', 'name' => 'Formulário', 'mimeType' => 'application/vnd.google-apps.form'],
        ]])]);
        $client = new DriveClient(static fn () => 'token');

        $root = $client->browse(null);
        $this->assertSame(['shared', 'a'], array_column($root['items'], 'id'));
        $this->assertSame(['a'], array_column($client->browse(null, '', $root['next'])['items'], 'id'));
        Http::assertSent(static fn ($r) => str_contains(urldecode($r->url()), "'root' in parents and trashed = false"));
        Http::assertSent(static fn ($r) => str_contains($r->url(), 'pageToken=mais'));
    }
}
