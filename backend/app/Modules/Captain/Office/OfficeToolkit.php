<?php

namespace App\Modules\Captain\Office;

use App\Core\Database\Casts\DecimalValue;
use App\Core\Database\Model;
use App\Core\Errors\AppError;
use App\Models\Contact;
use App\Models\Matter;
use App\Modules\Matters\MattersService;
use DateTimeInterface;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Throwable;

/**
 * O que as ferramentas do Orvya IA têm em comum ao ler o pedido e montar o cartão: textos, datas e valores, as linhas do
 * que muda, o processo e o contato conferidos e o motivo de uma falha em português.
 */
trait OfficeToolkit
{
    /** Fim da descrição de toda ferramenta que altera. */
    private const CONFIRM = ' Só grava depois que a pessoa confirma no cartão que aparece na tela: chame direto, sem pedir confirmação em texto.';

    /** Nome dos campos nos erros de validação dos serviços. */
    private const FIELD_NAMES = [
        'contactId' => 'contato', 'matterId' => 'processo', 'assignedToId' => 'responsável', 'responsibleId' => 'responsável', 'roleId' => 'qualificação',
        'phone' => 'telefone', 'phones' => 'pessoas', 'connectionId' => 'número do escritório', 'subject' => 'nome', 'body' => 'mensagem', 'templateId' => 'modelo',
        'documentId' => 'documento', 'tagIds' => 'etiquetas', 'clientIds' => 'clientes', 'noteHtml' => 'registro', 'contentHtml' => 'registro', 'text' => 'texto',
        'description' => 'descrição', 'value' => 'valor', 'dueDate' => 'vencimento', 'settledAt' => 'data da baixa', 'date' => 'data', 'counterpartId' => 'contato',
        'categoryId' => 'categoria', 'costCenterId' => 'centro de custo', 'accountId' => 'conta', 'documentNumber' => 'número do documento', 'kind' => 'tipo', 'url' => 'link',
    ];

    /** @param array<string, mixed> $props @param list<string> $required @return array<string, mixed> */
    private static function obj(array $props, array $required = []): array
    {
        return ['type' => 'object', 'properties' => (object) $props, 'required' => $required];
    }

    /** @return array<string, string> */
    private static function s(?string $description = null): array
    {
        return ['type' => 'string'] + ($description !== null ? ['description' => $description] : []);
    }

    /** @return array<string, string> */
    private static function flag(?string $description = null): array
    {
        return ['type' => 'boolean'] + ($description !== null ? ['description' => $description] : []);
    }

    /** @param list<string> $values @return array<string, mixed> */
    private static function choice(array $values, ?string $description = null): array
    {
        return ['type' => 'string', 'enum' => $values] + ($description !== null ? ['description' => $description] : []);
    }

    /** @return array<string, mixed> */
    private static function texts(?string $description = null): array
    {
        return ['type' => 'array', 'items' => ['type' => 'string']] + ($description !== null ? ['description' => $description] : []);
    }

    /** @param array<string, mixed> $in */
    private static function str(array $in, string $key): string
    {
        return is_scalar($in[$key] ?? null) ? trim((string) $in[$key]) : '';
    }

    /** @param array<string, mixed> $in @return list<string> */
    private static function strings(array $in, string $key): array
    {
        $values = array_map(static fn ($v) => is_scalar($v) ? trim((string) $v) : '', (array) ($in[$key] ?? []));

        return array_values(array_unique(array_filter($values, static fn (string $v) => $v !== '')));
    }

    /** O argumento pede para tirar o vínculo ("nenhum"). Vazio não conta: é o campo que o modelo deixou em branco. */
    private static function none(string $value): bool
    {
        return in_array(self::fold($value), ['nenhum', 'nenhuma', 'ninguem', 'null', 'desvincular'], true);
    }

    private static function fold(string $text): string
    {
        return trim((string) preg_replace('/\s+/u', ' ', Str::lower(Str::ascii($text))));
    }

    /**
     * Linhas do cartão: rótulo, antes (só na edição) e depois. As vazias saem.
     *
     * @param  list<array{0: string, 1: ?string, 2: ?string}>  $rows
     * @return list<array{label: string, before: ?string, after: ?string}>
     */
    private static function rows(array $rows): array
    {
        $out = [];
        foreach ($rows as [$label, $before, $after]) {
            if (($before === null || $before === '') && ($after === null || $after === '')) {
                continue;
            }
            $out[] = ['label' => $label, 'before' => $before, 'after' => $after];
        }

        return $out;
    }

    private static function yes(bool $value): string
    {
        return $value ? 'Sim' : 'Não';
    }

    private static function no(string $message): AppError
    {
        return new AppError(422, 'CAPTAIN_WRITE', $message);
    }

    /**
     * O que o cartão mostra de um registro, guardado no `input` para a conferência da hora de gravar.
     *
     * @param  list<string>  $fields
     * @return array<string, mixed>
     */
    private static function seen(Model $row, array $fields): array
    {
        $out = [];
        foreach ($fields as $field) {
            $value = $row->getAttribute($field);
            $out[$field] = $value instanceof DateTimeInterface ? $value->format('Y-m-d') : $value;
        }

        return $out;
    }

    /**
     * Nada é gravado se outra pessoa mudou, depois do pedido, o que o cartão mostrou. O cartão montado antes desta
     * conferência não traz o que foi visto e segue.
     *
     * @param  array<string, mixed>  $seen  o que {@see seen()} guardou
     * @param  array<string, mixed>  $own  o que outros cartões da mesma resposta já gravaram no registro
     */
    private static function requireUnchanged(string $what, Model $row, array $seen, array $own = []): void
    {
        foreach (self::seen($row, array_keys($seen)) as $field => $now) {
            if ($now !== $seen[$field] && ! (array_key_exists($field, $own) && $now === $own[$field])) {
                throw self::no("$what mudou depois do pedido, e nada foi gravado. Consulte de novo e peça a alteração outra vez.");
            }
        }
    }

    /** Texto dentro do limite do campo: o que passa é recusado, e não cortado sem a pessoa ver. */
    private static function within(string $text, int $max, string $what): string
    {
        $length = mb_strlen($text);
        if ($length > $max) {
            throw self::no("$what: o texto tem ".number_format($length, 0, ',', '.').' caracteres, e o limite é '.number_format($max, 0, ',', '.').'. Encurte o texto.');
        }

        return $text;
    }

    private static function date(string $value, string $what): string
    {
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $d) !== 1 || ! checkdate((int) $d[2], (int) $d[3], (int) $d[1])) {
            throw self::no("$what: data inválida. Use AAAA-MM-DD.");
        }

        return $value;
    }

    private static function br(?string $date): ?string
    {
        return $date !== null && $date !== '' ? Carbon::parse(substr($date, 0, 10))->format('d/m/Y') : null;
    }

    private static function when(mixed $value): ?string
    {
        return $value !== null && $value !== '' ? Carbon::parse($value)->setTimezone(OfficeContext::TZ)->format('d/m/Y H:i') : null;
    }

    /** Valor positivo em reais como o cadastro grava: aceita "1.500,50", "1500,50" e "1500.50". */
    private static function amount(string $value): string
    {
        $v = str_replace(['R$', ' ', "\u{A0}"], '', $value);
        if (str_contains($v, ',')) {
            $v = str_replace(['.', ','], ['', '.'], $v);
        }
        if (preg_match('/^\d{1,12}(\.\d{1,2})?$/', $v) !== 1 || (float) $v <= 0) {
            throw self::no('Valor inválido: use reais, como 1500.50.');
        }

        return (string) DecimalValue::normalize($v);
    }

    private static function reais(mixed $value): string
    {
        return 'R$ '.number_format((float) $value, 2, ',', '.');
    }

    /** Processo que a pessoa vê, fora do segredo de justiça. */
    private static function matterFor(string $id): Matter
    {
        if ($id === '') {
            throw self::no('Informe o id do processo.');
        }
        $m = app(MattersService::class)->getVisible($id);
        if ($m->judicialSecrecy) {
            throw new AppError(422, 'CAPTAIN_SECRECY', OfficeContext::SECRECY);
        }

        return $m;
    }

    private static function contactFor(string $id): Contact
    {
        if ($id === '') {
            throw self::no('Informe o id do contato.');
        }

        return Contact::query()->whereNull('deletedAt')->find($id) ?? throw self::no('Contato não encontrado: busque com buscar_contatos.');
    }

    /** O processo ligado hoje a um registro, para o cartão: o que a pessoa não vê fica sem o nome. */
    private static function matterName(?string $id): ?string
    {
        if ($id === null || $id === '') {
            return null;
        }
        try {
            $m = app(MattersService::class)->getVisible($id);
        } catch (AppError) {
            return 'Processo sem acesso';
        }

        return $m->judicialSecrecy ? 'Processo em segredo de justiça' : (string) $m->title;
    }

    private static function contactName(?string $id): ?string
    {
        return $id !== null && $id !== '' ? (string) (Contact::query()->where('id', $id)->value('name') ?? 'Contato excluído') : null;
    }

    /**
     * As etiquetas pedidas pelo nome, entre as cadastradas.
     *
     * @param  list<string>  $names
     * @param  array<string, string>  $all  id => nome
     * @return list<string> ids
     */
    private static function tagIds(array $names, array $all, string $what): array
    {
        $out = [];
        foreach ($names as $name) {
            $id = isset($all[$name]) ? $name : array_search(self::fold($name), array_map(self::fold(...), $all), true);
            if ($id === false) {
                throw self::no($what.' «'.mb_substr($name, 0, 80).'» não existe. '.($all !== [] ? 'Cadastradas: '.implode(', ', array_slice($all, 0, 40)).'.' : 'Nenhuma foi cadastrada: um administrador cria em Configurações.'));
            }
            $out[] = (string) $id;
        }

        return array_values(array_unique($out));
    }

    /** A lista com os que entram e sem os que saem. @param list<string> $current @param list<string> $add @param list<string> $remove @return list<string> */
    private static function mergeTags(array $current, array $add, array $remove): array
    {
        return array_values(array_diff(array_unique([...$current, ...$add]), $remove));
    }

    /**
     * As partes de uma alteração, na ordem. Cada uma grava sozinha: se uma falhar depois de outra ter sido feita, o
     * resultado diz o que ficou de fora; se a primeira falhar, nada mudou e o erro é o dela.
     *
     * @param  array<string, callable(): mixed>  $steps
     * @return array{ok: string, aviso?: string}
     */
    private static function run(array $steps, string $done): array
    {
        $failed = [];
        $made = 0;
        foreach ($steps as $what => $step) {
            try {
                $step();
                $made++;
            } catch (Throwable $e) {
                if (count($steps) === 1) {
                    throw $e;
                }
                $failed[] = $what.' ('.rtrim(self::failure($e), '.').')';
            }
        }
        if ($made === 0) {
            throw self::no('Nada foi alterado: '.implode('; ', $failed).'.');
        }

        return ['ok' => $done, ...($failed !== [] ? ['aviso' => 'Não mudou: '.implode('; ', $failed).'.'] : [])];
    }

    /** Motivo da falha, para o Orvya IA e para o cartão: os erros de campo com o nome do campo em português. */
    private static function failure(Throwable $e): string
    {
        if ($e instanceof AppError) {
            $fields = $e->details['fieldErrors'] ?? null;
            if (is_array($fields) && $fields !== []) {
                return 'Dados inválidos: '.implode('; ', array_map(static function ($f) {
                    $path = explode('.', (string) preg_replace('/\[\d+\]/', '', (string) ($f['path'] ?? '')))[0];

                    return (self::FIELD_NAMES[$path] ?? 'campo').': '.rtrim((string) ($f['message'] ?? 'inválido'), '.');
                }, $fields)).'.';
            }

            return $e->getMessage();
        }
        if ($e instanceof ModelNotFoundException) {
            return 'O registro mudou ou não existe mais. Consulte de novo antes de alterar.';
        }
        report($e);
        if ($e instanceof QueryException) {
            return match ($e->errorInfo[0] ?? null) {
                '23505' => 'Já existe um registro com esses dados.',
                '23503' => 'O registro está em uso e não pode ser alterado assim.',
                default => 'Não foi possível gravar a alteração.',
            };
        }

        return 'Não foi possível concluir a alteração agora.';
    }
}
