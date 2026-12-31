<?php

namespace App\Modules\WhatsApp;

use App\Core\Jobs\JobsService;
use App\Core\Services\AuditService;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppTemplate;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * Modelos do "Lembrar pelo WhatsApp" (31/12/2026, pedido do dono), nos números da API oficial: o Orvya os envia à análise
 * da Meta quando o número é conectado, com o mesmo desenho do lembrete que sai pelos números de QR Code
 * (`frontend/apps/web/src/modules/activities/reminder.ts`, que também escolhe e preenche o modelo).
 *
 * A Meta não aceita campo vazio nem campo no fim do texto: cada combinação de linhas é um modelo, e todos terminam com a
 * mesma frase. Mudou um texto? Mude também o nome (`PREFIX`): modelo aprovado não é reescrito aqui.
 */
class ReminderTemplates
{
    public const JOB = 'whatsapp.reminders.submit';

    private const PREFIX = 'lembrete_orvya_';

    private const LANGUAGE = 'pt_BR';

    private const CLOSING = 'Em caso de dúvida, responda a esta mensagem.';

    private const EXAMPLES = [
        'titulo' => 'Audiência de conciliação', 'atividade' => 'Evento: Reunião sobre o processo', 'data' => '20/11/2026', 'horario' => '14:30 às 15:30',
        'processo' => '0001234-56.2026.8.16.0001 - Ana Souza x Banco Exemplo', 'polo_ativo' => 'Ana Souza', 'polo_passivo' => 'Banco Exemplo',
        'local' => 'Rua das Flores, 100, sala 2, Curitiba', 'link' => 'https://exemplo.com.br/sala',
    ];

    public function __construct(private AuditService $audit, private JobsService $jobs) {}

    public static function is(string $name): bool
    {
        return str_starts_with($name, self::PREFIX);
    }

    /** "lembrete_orvya_atividade_processo_horario_link" vira "Lembrete de atividade, com processo, horário e link". */
    public static function title(string $name): string
    {
        $parts = explode('_', substr($name, strlen(self::PREFIX)));
        $kind = array_shift($parts) === 'audiencia' ? 'Lembrete de audiência' : 'Lembrete de atividade';
        $with = array_map(static fn (string $p) => $p === 'horario' ? 'horário' : $p, $parts);
        $last = array_pop($with);

        return $last === null ? $kind : $kind.', com '.($with === [] ? '' : implode(', ', $with).' e ').$last;
    }

    /** @return array<string, string> o nome e o texto de cada modelo */
    public static function all(): array
    {
        $out = [];
        foreach (['' => '', '_processo' => "\n*Processo:* {{processo}}"] as $a => $matter) {
            foreach (['' => '', '_link' => "\n*Link:* {{link}}"] as $b => $link) {
                $out[self::PREFIX.'audiencia'.$a.$b] = "*Lembrete*: {{titulo}}\n*Data:* {{data}}\n*Horário:* {{horario}}$matter$link\n\n".self::CLOSING;
            }
        }
        $matters = [
            '' => '',
            '_processo' => "\nProcesso: {{processo}}",
            '_processo_partes' => "\nProcesso: {{processo}}\n\nPartes:\nPolo ativo: {{polo_ativo}}\nX\nPolo passivo: {{polo_passivo}}",
        ];
        $places = [
            '' => ['', ''],
            '_horario' => ["\nHorário: {{horario}}", ''],
            '_horario_local' => ["\nHorário: {{horario}}", "\nLocal: {{local}}"],
            '_horario_link' => ["\nHorário: {{horario}}", "\n\nLink da reunião: {{link}}"],
        ];
        foreach ($matters as $a => $matter) {
            foreach ($places as $b => [$time, $place]) {
                $out[self::PREFIX.'atividade'.$a.$b] = "*Lembrete*\n\n{{atividade}}\nData: {{data}}$time$matter$place\n\n".self::CLOSING;
            }
        }

        return $out;
    }

    public function enqueue(WhatsAppConnection $c): void
    {
        $this->jobs->enqueue(self::JOB, ['id' => $c->id, '__tenantId' => $c->tenantId], ['attempts' => 5, 'backoff' => ['type' => 'exponential', 'delay' => 60000]]);
    }

    /** Números conectados antes de os modelos existirem, ou que a Meta não atendeu na hora: uma tentativa por dia. */
    public function pending(): void
    {
        $rows = WhatsAppConnection::admin()->where('status', 'ACTIVE')->where('mode', '<>', 'QR')->where('suspended', false)->whereNull('remindersAt')->get(['id', 'tenantId']);
        foreach ($rows as $c) {
            if (Cache::add('whatsapp:reminders:'.$c->id, 1, 20 * 3600)) {
                $this->enqueue($c);
            }
        }
    }

    /** Envia à análise os que faltam na conta. O recusado pela Meta não é reenviado, nem o que alguém apagou depois. */
    public function submit(string $id): void
    {
        $c = WhatsAppConnection::query()->where('id', $id)->where('status', 'ACTIVE')->where('mode', '<>', 'QR')->whereNull('remindersAt')->first();
        if (! $c) {
            return;
        }
        // Sem saber o que já existe na conta, nada é criado: outro número dela pode ter enviado os mesmos.
        if (! app(TemplatesService::class)->sync($c)) {
            return;
        }
        $known = WhatsAppTemplate::query()->where('connectionId', $c->id)->where('language', self::LANGUAGE)->pluck('name')->all();
        $missing = array_diff_key(self::all(), array_flip($known));
        $meta = app(ConnectionService::class)->client($c);
        $created = [];
        foreach ($missing as $name => $body) {
            $components = [['type' => 'BODY', 'text' => $body, 'example' => ['body_text_named_params' => array_map(static fn (string $n) => ['param_name' => $n, 'example' => self::EXAMPLES[$n]], TemplatesService::variables($body))]]];
            try {
                $r = $meta->createTemplate($c->wabaId, ['name' => $name, 'language' => self::LANGUAGE, 'category' => 'UTILITY', 'components' => $components, 'parameter_format' => 'named']);
            } catch (MetaException $e) {
                Log::warning("[WhatsApp] Modelo $name não enviado: ".$e->getMessage());
                // 100: este texto ou este nome não serve, e os outros seguem. O resto é da conta ou da Meta e vale para todos.
                if ($e->metaCode === 100) {
                    continue;
                }
                if ($e->transient()) {
                    throw $e;
                }

                return;
            }
            if (($r['id'] ?? '') === '') {
                continue;
            }
            WhatsAppTemplate::query()->updateOrCreate(['connectionId' => $c->id, 'metaId' => (string) $r['id']], [
                'tenantId' => $c->tenantId, 'name' => $name, 'language' => self::LANGUAGE, 'category' => (string) ($r['category'] ?? 'UTILITY'),
                'status' => TemplatesService::status((string) ($r['status'] ?? 'PENDING')), 'parameterFormat' => 'NAMED', 'components' => $components,
            ]);
            $created[] = $name;
        }
        if ($created !== []) {
            $this->audit->log(['action' => 'whatsapp.template.reminders', 'entity' => 'WhatsAppConnection', 'entityId' => $c->id, 'after' => ['names' => $created]]);
            app(WhatsAppAccess::class)->changed($c);
        } elseif (count($missing) === count(self::all())) {
            return; // nenhum aceito: a causa é da conta, e a rotina tenta de novo no dia seguinte
        }
        WhatsAppConnection::query()->where('id', $c->id)->update(['remindersAt' => Carbon::now()]);
    }
}
