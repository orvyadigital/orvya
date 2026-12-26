<?php

namespace App\Modules\Agreements;

use App\Core\Errors\AppError;
use App\Core\Services\RateLimitService;
use App\Core\Shared\Dates;
use App\Core\Shared\Validators;
use App\Core\Support\Phone;
use App\Models\Contact;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

/**
 * A conversa de WhatsApp e quem fala nela. Vem só dos cabeçalhos que o servidor do atendimento acrescenta. A identidade é o
 * CPF mais um segundo dado que confere com o cadastro, e vale só nesta conversa: os ids que chegam no corpo não bastam para
 * ler nem alterar nada.
 */
final readonly class AgreementConversation
{
    /** Tentativas erradas por conversa e por dia. */
    public const ATTEMPTS = 5;

    /** Abrir outra conversa não renova as tentativas indefinidamente. */
    private const ATTEMPTS_PER_CONTACT = 10;

    private const ATTEMPTS_PER_CPF = 15;

    private const DAY = 86400;

    private const IDENTITY_SECONDS = 12 * 3600;

    private const UUID = '/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/D';

    private const MISMATCH = 'os dados não conferem com o cadastro. Peça o CPF e, junto, o nome completo ou a data de nascimento.';

    private function __construct(
        public string $tenantId,
        public string $id,
        public string $message,
        public string $contactId,
        /** Telefone da conversa informado pelo servidor do atendimento, só dígitos com DDI; vazio enquanto ele não o manda. */
        public string $phone,
    ) {}

    public static function fromRequest(Request $request, string $tenantId): ?self
    {
        $read = static fn (string $name): string => trim((string) $request->header($name));
        $id = strtolower($read('X-Libredesk-Conversation-UUID'));
        $contact = $read('X-Libredesk-Contact-Id');
        $message = strtolower($read('X-Libredesk-Message-UUID'));
        if (! preg_match(self::UUID, $id) || ! preg_match('/^[1-9][0-9]{0,17}$/D', $contact)) {
            return null;
        }

        return new self($tenantId, $id, preg_match(self::UUID, $message) ? $message : '', $contact, (string) Phone::e164($read('X-Libredesk-Contact-Phone')));
    }

    /**
     * Confere CPF e segundo dado. CPF que não existe e segundo dado errado têm a mesma resposta. Roda no contexto do escritório.
     */
    public function identify(string $cpf, string $name, string $birthDate): Contact
    {
        $cpf = Validators::onlyDigits($cpf);
        $keys = ["agreements:id:conversation:{$this->tenantId}:{$this->id}" => self::ATTEMPTS, "agreements:id:contact:{$this->tenantId}:{$this->contactId}" => self::ATTEMPTS_PER_CONTACT, 'agreements:id:cpf:'.hash('sha256', "{$this->tenantId}:$cpf") => self::ATTEMPTS_PER_CPF];
        $rate = app(RateLimitService::class);
        try {
            foreach ($keys as $key => $max) {
                $rate->hit($key, $max, self::DAY);
            }
        } catch (AppError $e) {
            if ($e->status !== 429) {
                throw $e;
            }
            throw new AgreementRefusal(AgreementRefusal::IDENTITY, 'as tentativas de identificação de hoje acabaram. Passe a conversa para a equipe.');
        }
        $contacts = Validators::isValidCpf($cpf)
            ? Contact::query()->whereNull('deletedAt')->where('kind', 'PERSON')->whereRaw("regexp_replace(coalesce(documents->>'cpf', ''), '\\D', '', 'g') = ?", [$cpf])->orderBy('id')->limit(5)->get()
            : collect();
        $contact = $contacts->first(fn (Contact $c) => $this->secondDatum($c, $name, $birthDate));
        if (! $contact) {
            throw new AgreementRefusal(AgreementRefusal::IDENTITY, self::MISMATCH);
        }
        foreach (array_keys($keys) as $key) {
            $rate->refund($key);
        }
        Cache::put($this->key(), $contact->id, self::IDENTITY_SECONDS);

        return $contact;
    }

    /** O devedor confirmado nesta conversa. */
    public function debtorId(): string
    {
        $id = Cache::get($this->key());
        if (! is_string($id)) {
            throw new AgreementRefusal(AgreementRefusal::IDENTITY, 'use antes fl_consultar_devedor com o CPF e o nome completo ou a data de nascimento.');
        }

        return $id;
    }

    /** Telefones do cadastro, com DDI. @return list<string> */
    public static function phonesOf(Contact $contact): array
    {
        return array_values(array_filter(array_map(static fn ($p) => is_array($p) ? Phone::e164((string) ($p['number'] ?? '')) : null, (array) $contact->phones)));
    }

    /** O mesmo telefone, com ou sem o nono dígito, que o WhatsApp omite em números antigos. */
    public static function samePhone(string $a, string $b): bool
    {
        $shape = static fn (string $p) => str_starts_with($p, '55') && strlen($p) >= 12 ? substr($p, 0, 4).substr($p, -8) : $p;

        return $a !== '' && $shape($a) === $shape($b);
    }

    private function secondDatum(Contact $contact, string $name, string $birthDate): bool
    {
        foreach (self::phonesOf($contact) as $phone) {
            if (self::samePhone($this->phone, $phone)) {
                return true;
            }
        }
        $clean = static fn (string $n) => trim((string) preg_replace('/[^a-z]+/', ' ', Str::lower(Str::ascii($n))));
        // Só um nome não identifica: exige nome e sobrenome.
        if (str_contains($clean($name), ' ') && $clean($name) === $clean($contact->name)) {
            return true;
        }
        $iso = preg_match('#^(\d{2})/(\d{2})/(\d{4})$#D', $birthDate, $m) ? "$m[3]-$m[2]-$m[1]" : $birthDate;

        return $contact->birthDate !== null && Dates::isValidISODate($iso) && $contact->birthDate->format('Y-m-d') === $iso;
    }

    private function key(): string
    {
        return "agreements:debtor:{$this->tenantId}:{$this->id}";
    }
}
