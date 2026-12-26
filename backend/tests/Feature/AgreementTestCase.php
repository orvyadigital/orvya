<?php

namespace Tests\Feature;

use App\Core\Shared\Validators;
use App\Models\Activity;
use App\Models\AgreementSettings;
use App\Models\Contact;
use App\Models\Matter;
use App\Models\MatterParty;
use App\Models\Tenant;
use App\Models\User;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Agreements\AgreementSettingsService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use stdClass;
use Tests\ApiClient;
use Tests\TestCase;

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

    /** Data daqui a `$days` dias, no fuso das regras. */
    protected static function day(int $days): string
    {
        return ActivityUtils::addDaysIso(ActivityUtils::spToday(Carbon::now()), $days);
    }
}
