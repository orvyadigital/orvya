<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Jobs\HandlerJob;
use App\Core\Services\StorageService;
use App\Core\Shared\Validators;
use App\Models\Activity;
use App\Models\ActivityTitleItem;
use App\Models\Agreement;
use App\Models\AgreementSettings;
use App\Models\Contact;
use App\Models\DocumentTemplate;
use App\Models\FinancialAccount;
use App\Models\Matter;
use App\Models\MatterParty;
use App\Models\OdsignEnvelope;
use App\Models\Tenant;
use App\Models\User;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Agreements\AgreementDocument;
use App\Modules\Agreements\AgreementRules;
use App\Modules\Agreements\AgreementSettingsService;
use App\Modules\Agreements\AgreementSteps;
use App\Modules\Documents\CleanDocument;
use App\Modules\Odsign\OdsignEnvelopesService;
use Illuminate\Http\Client\Request as EngineRequest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use stdClass;
use Tests\ApiClient;
use Tests\TestCase;
use ZipArchive;

/** Base dos testes dos acordos pelo WhatsApp: um escritório fictício, um devedor e as chamadas como o atendimento as faz. */
abstract class AgreementTestCase extends TestCase
{
    protected const INBOX = '15';

    /** @var array{client: ApiClient, user: User, tenant: Tenant, email: string} */
    protected array $office;

    protected AgreementSettings $settings;

    protected string $key;

    protected string $cpf;

    protected Contact $debtor;

    protected Matter $matter;

    private int $done = 0;

    /** @var list<array<string, string>> valores com que o termo foi preenchido */
    protected array $filled = [];

    /** @var list<string> o texto do modelo de cada termo, antes de preencher */
    protected array $terms = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->office = $this->createTenantWithOwner();
        [$this->settings, $this->key] = $this->enable($this->office);
        [$this->debtor, $this->cpf] = $this->person($this->office, 'Devedora Fictícia da Silva', ['birthDate' => '1990-05-20', 'phones' => [['type' => 'MOBILE', 'number' => '45999990001']]]);
        $this->matter = $this->lawsuit($this->office, $this->debtor);
    }

    /** @return array{0: AgreementSettings, 1: string} */
    protected function enable(array $office, array $overrides = []): array
    {
        $service = app(AgreementSettingsService::class);
        $settings = $service->prepare($office['tenant']->id);
        $settings->update($overrides + ['writesEnabled' => true, 'inboxId' => self::INBOX, 'responsibleId' => $office['user']->id]);

        return [$settings, $service->createKey($settings, $office['user']->id)];
    }

    /** @return array{0: Contact, 1: string} contato e CPF fictício válido */
    protected function person(array $office, string $name, array $extra = []): array
    {
        $cpf = Validators::cpfFromBase(str_pad((string) random_int(1, 999_999_999), 9, '0', STR_PAD_LEFT));

        return [Contact::admin()->create($extra + ['tenantId' => $office['tenant']->id, 'kind' => 'PERSON', 'name' => $name, 'documents' => ['cpf' => $cpf], 'createdById' => $office['user']->id]), $cpf];
    }

    protected function lawsuit(array $office, Contact $debtor, array $extra = []): Matter
    {
        $tenantId = $office['tenant']->id;
        [$creditor] = $this->person($office, 'Loja Credora Fictícia', ['kind' => 'COMPANY']);
        $matter = Matter::admin()->create($extra + [
            'tenantId' => $tenantId, 'type' => 'LAWSUIT', 'title' => 'Processo de teste', 'status' => 'ACTIVE', 'visibility' => 'PUBLIC', 'claimValue' => '500.00', 'courtDivision' => '1º Juizado Especial Cível de Cidade Teste/PR',
            'responsibleId' => $office['user']->id, 'createdById' => $office['user']->id,
        ]);
        MatterParty::admin()->create(['tenantId' => $tenantId, 'matterId' => $matter->id, 'contactId' => $creditor->id, 'pole' => 'ACTIVE', 'isClient' => true]);
        MatterParty::admin()->create(['tenantId' => $tenantId, 'matterId' => $matter->id, 'contactId' => $debtor->id, 'pole' => 'PASSIVE']);

        return $matter;
    }

    protected function agreementTask(string $status, string $description, ?Matter $matter = null): Activity
    {
        return Activity::admin()->create([
            'tenantId' => $this->office['tenant']->id, 'type' => 'TASK', 'title' => 'Acordo (Confirmação de Recebimento)', 'status' => $status, 'description' => $description,
            'matterId' => ($matter ?? $this->matter)->id, 'responsibleId' => $this->office['user']->id, 'createdById' => $this->office['user']->id,
        ]);
    }

    /** @return array<string, string> */
    protected function conversation(array $extra = []): array
    {
        return $extra + [
            'X-Libredesk-Conversation-UUID' => (string) Str::uuid(), 'X-Libredesk-Message-UUID' => (string) Str::uuid(), 'X-Libredesk-Contact-Id' => (string) random_int(10_000_000, 999_999_999),
            'X-Libredesk-Inbox-Id' => self::INBOX, 'X-Libredesk-Contact-Verified' => 'false',
        ];
    }

    /** A pessoa mandou outra mensagem. @param array<string, string> $conversation @return array<string, string> */
    protected function next(array $conversation): array
    {
        return ['X-Libredesk-Message-UUID' => (string) Str::uuid()] + $conversation;
    }

    protected function tool(string $name, array $arguments, array $headers, ?string $key = null): TestResponse
    {
        $server = ['CONTENT_TYPE' => 'application/json', 'HTTP_AUTHORIZATION' => 'Bearer '.($key ?? $this->key)];
        foreach ($headers as $header => $value) {
            $server['HTTP_'.strtoupper(str_replace('-', '_', $header))] = $value;
        }

        return $this->call('POST', "/api/atende/ferramentas/$name", [], [], [], $server, json_encode($arguments === [] ? new stdClass : $arguments));
    }

    /** @return array<string, mixed> */
    protected function ok(string $name, array $arguments, array $headers): array
    {
        $answer = $this->tool($name, $arguments, $headers)->assertOk()->json();
        $this->assertTrue($answer['ok'], "$name: ".($answer['erro'] ?? ''));

        return $answer['resultado'];
    }

    protected function refused(string $code, string $name, array $arguments, array $headers): string
    {
        $answer = $this->tool($name, $arguments, $headers)->assertOk()->json();
        $this->assertFalse($answer['ok'], "$name deveria recusar: ".json_encode($answer, JSON_UNESCAPED_UNICODE));
        $this->assertStringStartsWith("$code: ", $answer['erro']);

        return $answer['erro'];
    }

    /** Conversa com a devedora já confirmada. @return array<string, string> */
    protected function identified(array $extra = []): array
    {
        $conversation = $this->conversation($extra);
        $this->ok('fl_consultar_devedor', ['cpf' => $this->cpf, 'nome_completo' => $this->debtor->name], $conversation);

        return $conversation;
    }

    /**
     * O escritório pronto para fechar acordos: modelo Word, conta de boletos simulada, título da tarefa e ODSign em memória. As
     * tarefas em segundo plano ficam na fila até `work()`.
     */
    protected function ready(?EfiFake $efi = null): OdsignFake
    {
        Queue::fake();
        $tenantId = $this->office['tenant']->id;
        $odsign = new OdsignFake;
        $odsign->install();
        $start = $this->office['client']->post('/odsign/oauth/start', ['mode' => 'connect'])->assertOk();
        $this->office['client']->get('/odsign/oauth/callback?'.http_build_query($odsign->authorize($start->json('authorizeUrl'))));
        $efi?->install();
        Http::fake([
            'download.efipay.com.br/*' => static fn () => Http::response('%PDF-1.7 boleto', 200, ['Content-Type' => 'application/pdf']),
            '*/v1/documents/docx/inspect' => static fn () => Http::response(['variables' => $names = [...AgreementDocument::REQUIRED_VARIABLES, 'WhatsApp'], 'custom' => $names]),
            '*/v1/documents/docx/fill' => function (EngineRequest $r) {
                $body = json_decode($r->body(), true);
                $this->filled[] = (array) data_get($body, 'values');
                $this->terms[] = CleanDocument::docxText((string) base64_decode((string) data_get($body, 'templateBase64')));

                return Http::response(self::termDocx(), 200, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
            },
            '*/v1/documents/docx/pdf' => static fn () => Http::response('%PDF-1.7 termo', 200, ['Content-Type' => 'application/pdf']),
            '*/v1/pdf/boletos' => static fn (EngineRequest $q) => Http::response(['pdfBase64' => base64_encode('%PDF-1.7 '.count($q['items'])), 'failed' => []]),
        ]);
        $storageKey = app(StorageService::class)->key($tenantId, 'templates', 'acordo.docx');
        app(StorageService::class)->put($storageKey, self::termDocx(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        $template = DocumentTemplate::admin()->create([
            'tenantId' => $tenantId, 'title' => 'Acordo', 'fileName' => 'Acordo', 'storageKey' => $storageKey,
            'customVariables' => array_map(static fn (string $n) => ['name' => $n, 'label' => str_replace('_', ' ', $n)], [...AgreementDocument::REQUIRED_VARIABLES, 'WhatsApp']),
        ]);
        $account = FinancialAccount::admin()->create(['tenantId' => $tenantId, 'name' => 'Conta de teste', 'kind' => 'BANK']);
        $this->office['client']->post("/financial/accounts/{$account->id}/charge-provider/connect", $efi
            ? ['provider' => 'EFI', 'environment' => 'SANDBOX', 'clientId' => EfiFake::CLIENT_ID, 'clientSecret' => EfiFake::CLIENT_SECRET]
            : ['provider' => 'ASAAS', 'environment' => 'SIMULATED'])->assertStatus(200);
        $title = ActivityTitleItem::admin()->create(['tenantId' => $tenantId, 'type' => 'TASK', 'name' => 'Acordo (Confirmação de Recebimento)']);
        $this->settings->update(['templateId' => $template->id, 'accountId' => $account->id, 'titleItemId' => $title->id]);

        return $odsign;
    }

    /** Word mínimo e válido, só com a cláusula de pagamento. */
    private static function termDocx(): string
    {
        $file = (string) tempnam(sys_get_temp_dir(), 'docx');
        $zip = new ZipArchive;
        $zip->open($file, ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
        $zip->addFromString('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Acordo de R$ ${Valor_Total}, em ${Qtd_Parcelas} parcelas de R$ ${Valor_Parcela} cada, com primeiro vencimento em ${Primeiro_Vencimento} e as demais no mesmo dia dos meses subsequentes, a serem pagas mediante boleto bancário.</w:t></w:r></w:p></w:body></w:document>');
        $zip->close();
        $bytes = (string) file_get_contents($file);
        unlink($file);

        return $bytes;
    }

    /** Roda as tarefas de acordo que estão na fila e ainda não rodaram. */
    protected function work(): void
    {
        $jobs = Queue::pushed(HandlerJob::class, static fn (HandlerJob $job) => $job->jobName === AgreementSteps::JOB)->values();
        foreach ($jobs->slice($this->done) as $job) {
            Ctx::runAsTenant($job->data['__tenantId'], static fn () => app(AgreementSteps::class)->advance($job->data['id']));
        }
        $this->done = $jobs->count();
    }

    /** Parcelas iguais e mensais, no formato do corpo. @return list<array{vencimento: string, valor_centavos: int}> */
    protected static function installments(int $count, int $cents, int $firstInDays = 20): array
    {
        return array_map(static fn (array $p) => ['vencimento' => $p['dueDate'], 'valor_centavos' => $p['cents']], AgreementRules::schedule(self::day($firstInDays), $count, $cents));
    }

    /** @return array<string, mixed> */
    protected function preview(array $installments, array $conversation, ?Matter $matter = null): array
    {
        return $this->ok('fl_preparar_acordo', ['processo_id' => ($matter ?? $this->matter)->id, 'parcelas' => $installments, 'liberar_bloqueado' => false], $conversation);
    }

    /** Prévia, "sim" em outra mensagem e confirmação. @return array{0: Agreement, 1: array<string, string>} */
    protected function agreed(int $count = 3, int $cents = 18000): array
    {
        $conversation = $this->identified();
        $id = $this->preview(self::installments($count, $cents), $conversation)['previa_id'];
        $this->travel(30)->seconds();
        $conversation = $this->next($conversation);

        return [Agreement::admin()->findOrFail($this->ok('fl_confirmar_acordo', ['previa_id' => $id], $conversation)['acordo_id']), $conversation];
    }

    /** A pessoa assina, e o ODSign avisa. */
    protected function sign(OdsignFake $odsign, Agreement $a): void
    {
        $envelope = OdsignEnvelope::admin()->findOrFail($a->fresh()->envelopeId);
        $odsign->complete($envelope->odsignId);
        $this->signedEvent($envelope);
    }

    protected function signedEvent(OdsignEnvelope $envelope): void
    {
        Ctx::runAsTenant($envelope->tenantId, static fn () => app(OdsignEnvelopesService::class)->handleEvent('envelope.completed', $envelope->odsignId));
    }

    /** Data daqui a `$days` dias, no fuso das regras. */
    protected static function day(int $days): string
    {
        return ActivityUtils::addDaysIso(ActivityUtils::spToday(Carbon::now()), $days);
    }
}
