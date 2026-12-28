<?php

namespace App\Modules\Atende;

use App\Models\Membership;

/** Uma chamada de ferramenta: a pessoa confirmada, os dados que o modelo mandou e o acesso às rotas do app como ela. */
final class AtendeCall
{
    /** @param array<string, string> $input */
    public function __construct(public readonly SupportPerson $person, public readonly array $input, private readonly AppAsPerson $app) {}

    public function has(string $key): bool
    {
        return ($this->input[$key] ?? '') !== '';
    }

    public function text(string $key): string
    {
        return $this->input[$key] ?? '';
    }

    public function required(string $key, string $message): string
    {
        return $this->has($key) ? $this->input[$key] : throw new SupportToolDenied($message);
    }

    public function id(string $key, string $from): string
    {
        return AtendeAccess::id($this->required($key, "Informe $key, devolvido por $from."));
    }

    /** @param list<string> $values */
    public function choice(string $key, array $values, string $default = ''): string
    {
        $value = $this->has($key) ? $this->input[$key] : $default;
        if (! in_array($value, $values, true)) {
            throw new SupportToolDenied("Informe $key: ".implode(', ', $values).'.');
        }

        return $value;
    }

    /**
     * O valor do app para a opção escolhida.
     *
     * @param  array<string, string>  $map
     */
    public function pick(string $key, array $map, string $default = ''): string
    {
        return $map[$this->choice($key, array_keys($map), $default)];
    }

    public function yes(string $key, string $default = ''): bool
    {
        return $this->choice($key, ['sim', 'nao'], $default) === 'sim';
    }

    /** O vínculo da pessoa, exigindo que ela administre o escritório. */
    public function admin(): Membership
    {
        return $this->person->administrator();
    }

    /**
     * O registro da lista com aquele id.
     *
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    public static function byId(array $rows, string $id, string $missing): array
    {
        return array_find($rows, static fn (array $row) => $row['id'] === $id) ?? throw new SupportToolDenied($missing);
    }

    /** @param array<string, scalar|null> $query */
    public function get(string $path, array $query = []): mixed
    {
        return $this->app->call($this->person, 'GET', $path, $query);
    }

    /** @param array<string, mixed> $body */
    public function send(string $method, string $path, array $body = []): mixed
    {
        return $this->app->call($this->person, $method, $path, [], $body);
    }
}
