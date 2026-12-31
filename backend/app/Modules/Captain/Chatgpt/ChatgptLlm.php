<?php

namespace App\Modules\Captain\Chatgpt;

use App\Modules\Captain\Office\OfficeLlm;
use App\Modules\Captain\Office\OfficeLlmClient;
use App\Modules\Captain\Office\OfficeLlmException;
use App\Modules\Captain\Office\ToolInputStream;
use App\Modules\Captain\Tools\ToolApprovalRequired;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Motor da IA pelo plano do ChatGPT da pessoa: a Responses API da OpenAI, com o mesmo contrato de {@see OfficeLlm::run()}.
 * A conversa entra e sai nos blocos da Messages API, que é como o Orvya a guarda: quem conecta ou desconecta no meio de uma
 * confirmação continua de onde parou. O plano exige `store: false` e `stream: true`, recusa limite de tokens e temperatura,
 * e pede as funções dentro de um `namespace`. Ferramentas que rodam na Anthropic (pesquisa na web) ficam de fora.
 */
class ChatgptLlm
{
    private const NAMESPACE = 'orvya';

    private const MAX_TURNS = 16;

    /** Quem responde é o ChatGPT da pessoa: as instruções do escritório valem, o nome não. */
    private const IDENTITY = 'Nesta conversa você responde pela conta do ChatGPT da própria pessoa, dentro do Orvya. Se perguntarem quem você é, diga que é o ChatGPT; não se apresente como Orvya IA. Se as instruções citarem uma ferramenta que você não tem, siga sem ela.';

    /** Quem escreveu uma resposta guardada, pelo modelo dela: o ChatGPT da pessoa ou o Orvya IA. */
    public static function engineOf(?string $model): ?string
    {
        return $model === null ? null : (str_starts_with($model, 'claude') ? 'orvya' : 'chatgpt');
    }

    /**
     * @param  \Closure(?string): string  $token  devolve um token válido, pedido a cada volta; com o que foi recusado, um novo
     * @param  list<array<string, mixed>>  $messages
     * @param  list<array<string, mixed>>  $tools
     * @return array<string, mixed> como {@see OfficeLlm::run()}
     *
     * @throws OfficeLlmException
     */
    public function run(\Closure $token, string $model, string $system, array $messages, array $tools = [], ?callable $execute = null, ?callable $onEvent = null): array
    {
        $functions = array_values(array_filter($tools, static fn (array $t) => ! isset($t['server'])));
        $body = [
            'model' => $model, 'store' => false, 'stream' => true,
            'instructions' => str_replace(OfficeLlmClient::CACHE_BREAK, "\n\n", $system)."\n\n".self::IDENTITY,
        ];
        if ($functions !== []) {
            $body['tools'] = [[
                'type' => 'namespace', 'name' => self::NAMESPACE, 'description' => 'Consultas e alterações nos dados do escritório no Orvya.',
                'tools' => array_map(static fn (array $t) => ['type' => 'function', 'name' => $t['name'], 'description' => $t['description'], 'parameters' => $t['schema'], 'strict' => false], $functions),
            ]];
        }
        [$msgs, $used, $shown, $text] = [$messages, [], '', ''];
        $usage = ['inputTokens' => 0, 'outputTokens' => 0, 'cacheReadTokens' => 0];
        $transcript = [];
        try {
            for ($turn = 0; $turn < self::MAX_TURNS; $turn++) {
                [$emitted, $stopped] = [false, false];
                $request = $body + ['input' => self::input($msgs)];
                $bearer = $token(null);
                try {
                    $res = $this->turn($bearer, $request, $onEvent, $shown, $emitted, $stopped);
                } catch (OfficeLlmException $e) {
                    if (! in_array($e->kind, ['UPSTREAM', 'AUTH'], true) || $emitted) {
                        throw $e;
                    }
                    if ($e->kind === 'AUTH') {
                        $bearer = $token($bearer);
                    } else {
                        usleep(800_000);
                    }
                    $res = $this->turn($bearer, $request, $onEvent, $shown, $emitted, $stopped);
                }
                foreach ($usage as $k => $n) {
                    $usage[$k] = $n + $res['usage'][$k];
                }
                $text = trim(implode('', array_map(static fn (array $b) => $b['type'] === 'text' ? $b['text'] : '', $res['content'])));
                if ($text !== '') {
                    $shown .= ($shown !== '' ? "\n\n" : '').$text;
                }
                $result = ['text' => $onEvent !== null ? $shown : $text, 'tools' => &$used] + $usage;
                $calls = array_values(array_filter($res['content'], static fn (array $b) => $b['type'] === 'tool_use'));
                if ($stopped) {
                    return ['stopped' => true] + $result;
                }
                if ($calls === [] || $execute === null) {
                    return $result;
                }
                $msgs[] = ['role' => 'assistant', 'content' => $res['content']];
                [$results, $pending] = [[], []];
                foreach ($calls as $c) {
                    $used[] = $c['name'];
                    $input = (array) $c['input'];
                    try {
                        $results[] = ['type' => 'tool_result', 'tool_use_id' => $c['id'], 'content' => OfficeLlmClient::resultContent($execute($c['name'], $input))];
                    } catch (ToolApprovalRequired $needsApproval) {
                        $pending[] = ['id' => $c['id'], 'name' => $c['name'], 'input' => $input, 'summary' => $needsApproval->summary, 'detail' => $needsApproval->detail];
                    } catch (Throwable $t) {
                        $results[] = ['type' => 'tool_result', 'tool_use_id' => $c['id'], 'content' => 'Erro: '.$t->getMessage(), 'is_error' => true];
                    }
                }
                if ($pending !== []) {
                    return $result + ['paused' => true, 'transcript' => $msgs, 'results' => $results, 'pending' => $pending];
                }
                $msgs[] = ['role' => 'user', 'content' => $results];
                $transcript = $msgs;
            }
        } catch (OfficeLlmException $e) {
            [$e->usage, $e->transcript] = [$usage, $transcript];
            throw $e;
        }
        $message = 'O ChatGPT usou ferramentas demais nesta pergunta. Reformule de forma mais específica.';
        throw new OfficeLlmException('UPSTREAM', $message, $message);
    }

    /**
     * A conversa nos itens da Responses API. Blocos que só existem no outro motor (raciocínio, pesquisa na web) ficam de fora.
     *
     * @param  list<array<string, mixed>>  $messages
     * @return list<array<string, mixed>>
     */
    private static function input(array $messages): array
    {
        $items = [];
        foreach ($messages as $m) {
            $user = $m['role'] === 'user';
            $blocks = is_array($m['content']) ? $m['content'] : [['type' => 'text', 'text' => (string) $m['content']]];
            $parts = [];
            foreach ($user ? ($m['attachments'] ?? []) : [] as $f) {
                $parts[] = self::file((string) $f['mime'], (string) $f['data'], (string) $f['name']);
            }
            $flush = static function () use (&$parts, &$items, $user) {
                if ($parts !== []) {
                    $items[] = ['type' => 'message', 'role' => $user ? 'user' : 'assistant', 'content' => $parts];
                }
                $parts = [];
            };
            foreach ($blocks as $b) {
                $type = is_array($b) ? ($b['type'] ?? null) : null;
                if ($type === 'tool_use') {
                    $flush();
                    $items[] = ['type' => 'function_call', 'call_id' => $b['id'], 'namespace' => self::NAMESPACE, 'name' => $b['name'], 'arguments' => (string) json_encode((object) ($b['input'] ?? []), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)];
                } elseif ($type === 'tool_result') {
                    $flush();
                    $items[] = ['type' => 'function_call_output', 'call_id' => $b['tool_use_id'], 'output' => is_array($b['content'] ?? null) ? self::parts($b['content'], true) : (string) ($b['content'] ?? '')];
                } else {
                    array_push($parts, ...self::parts([$b], $user));
                }
            }
            $flush();
        }

        return $items;
    }

    /**
     * @param  list<mixed>  $blocks
     * @return list<array<string, mixed>>
     */
    private static function parts(array $blocks, bool $input): array
    {
        $parts = [];
        foreach ($blocks as $b) {
            $type = is_array($b) ? ($b['type'] ?? null) : null;
            if ($type === 'text' && trim((string) $b['text']) !== '') {
                $parts[] = ['type' => $input ? 'input_text' : 'output_text', 'text' => $b['text']];
            } elseif (in_array($type, ['image', 'document'], true) && ($b['source']['type'] ?? null) === 'base64') {
                $parts[] = self::file((string) $b['source']['media_type'], (string) $b['source']['data'], (string) ($b['title'] ?? 'documento.pdf'));
            }
        }

        return $parts;
    }

    /** @return array<string, string> */
    private static function file(string $mime, string $data, string $name): array
    {
        $url = "data:$mime;base64,$data";

        return str_starts_with($mime, 'image/') ? ['type' => 'input_image', 'image_url' => $url] : ['type' => 'input_file', 'filename' => $name, 'file_data' => $url];
    }

    /**
     * Uma volta: o texto segue para `$onEvent` conforme chega, e a resposta volta em blocos da Messages API.
     *
     * @param  array<string, mixed>  $body
     * @return array{content: list<array<string, mixed>>, usage: array{inputTokens: int, outputTokens: int, cacheReadTokens: int}}
     */
    private function turn(string $token, array $body, ?callable $onEvent, string $shown, bool &$emitted, bool &$stopped): array
    {
        try {
            $r = Http::withToken($token)->accept('text/event-stream')->connectTimeout(15)->timeout(180)
                ->withOptions(['stream' => true, 'read_timeout' => 180, 'allow_redirects' => false])
                ->post(rtrim((string) config('orvya.chatgpt.api_url'), '/').'/responses', $body);
        } catch (Throwable) {
            throw new OfficeLlmException('UPSTREAM', 'Não foi possível falar com a OpenAI.');
        }
        if (! $r->successful()) {
            throw self::error($r->status(), (array) $r->json('error'));
        }
        $inputs = new ToolInputStream;
        [$content, $partial, $usage, $done, $cut] = [[], '', [], false, false];
        foreach (self::events($r) as $e) {
            $signal = null;
            switch ($e['type'] ?? null) {
                case 'response.output_text.delta':
                case 'response.refusal.delta':
                    $chunk = (string) ($e['delta'] ?? '');
                    if ($chunk === '') {
                        break;
                    }
                    $partial .= $chunk;
                    if (! $emitted && $shown !== '') {
                        $chunk = "\n\n".ltrim($chunk);
                    }
                    $emitted = true;
                    $signal = $onEvent !== null ? $onEvent('text', ['text' => $chunk]) : null;
                    break;
                case 'response.output_item.added':
                    if (($e['item']['type'] ?? null) === 'function_call') {
                        $inputs->start((int) $e['output_index'], (string) $e['item']['call_id'], (string) $e['item']['name'], false);
                        $signal = $onEvent !== null ? $onEvent('tool', ['name' => (string) $e['item']['name']]) : null;
                    }
                    break;
                case 'response.function_call_arguments.delta':
                    $draft = $inputs->delta((int) $e['output_index'], (string) ($e['delta'] ?? ''));
                    $signal = $draft !== null && $onEvent !== null ? $onEvent('tool_input', $draft) : null;
                    break;
                case 'response.output_item.done':
                    array_push($content, ...self::blocks((array) ($e['item'] ?? [])));
                    break;
                case 'response.completed':
                case 'response.incomplete':
                    $usage = (array) ($e['response']['usage'] ?? []);
                    $done = true;
                    $cut = $e['type'] === 'response.incomplete';
                    break;
                case 'response.failed':
                    throw self::error(500, (array) ($e['response']['error'] ?? []));
                case 'error':
                    throw self::error(500, isset($e['error']) ? (array) $e['error'] : $e);
            }
            if ($signal === false) {
                $stopped = true;
                $r->toPsrResponse()->getBody()->close();
                $content = $partial !== '' ? [['type' => 'text', 'text' => $partial]] : [];
                break;
            }
            if ($done) {
                break;
            }
        }
        if (! $done && ! $stopped) {
            throw new OfficeLlmException('UPSTREAM', 'A resposta da OpenAI veio incompleta.');
        }
        if ($cut) {
            // Cortada no limite: uma ferramenta pedida pela metade não pode ser usada, e fica só o texto que chegou.
            $content = $partial !== '' ? [['type' => 'text', 'text' => $partial]] : throw new OfficeLlmException('REQUEST', 'A resposta da OpenAI foi cortada antes do fim.', 'O ChatGPT parou antes de terminar a resposta. Peça em partes menores.');
        }
        $cached = (int) ($usage['input_tokens_details']['cached_tokens'] ?? 0);

        return ['content' => $content, 'usage' => ['inputTokens' => max(0, (int) ($usage['input_tokens'] ?? 0) - $cached), 'outputTokens' => (int) ($usage['output_tokens'] ?? 0), 'cacheReadTokens' => $cached]];
    }

    /**
     * @param  array<string, mixed>  $item
     * @return list<array<string, mixed>>
     */
    private static function blocks(array $item): array
    {
        if (($item['type'] ?? null) === 'function_call') {
            $input = json_decode((string) ($item['arguments'] ?? ''), true);

            return [['type' => 'tool_use', 'id' => (string) $item['call_id'], 'name' => (string) $item['name'], 'input' => is_array($input) && $input !== [] ? $input : (object) []]];
        }
        $text = '';
        foreach (($item['type'] ?? null) === 'message' ? (array) ($item['content'] ?? []) : [] as $p) {
            $text .= (string) ($p['text'] ?? $p['refusal'] ?? '');
        }

        return $text !== '' ? [['type' => 'text', 'text' => $text]] : [];
    }

    /** @return \Generator<array<string, mixed>> os eventos da resposta, um por bloco `data:` */
    private static function events(Response $r): \Generator
    {
        $stream = $r->toPsrResponse()->getBody();
        $buffer = '';
        try {
            while (! $stream->eof()) {
                $buffer .= str_replace("\r", '', $stream->read(8192));
                while (($end = strpos($buffer, "\n\n")) !== false) {
                    $data = implode("\n", array_map(static fn (string $l) => ltrim(substr($l, 5)), array_filter(explode("\n", substr($buffer, 0, $end)), static fn (string $l) => str_starts_with($l, 'data:'))));
                    $buffer = substr($buffer, $end + 2);
                    $event = json_decode($data, true);
                    if (is_array($event)) {
                        yield $event;
                    }
                }
            }
        } catch (\RuntimeException $e) {
            throw $e instanceof OfficeLlmException ? $e : new OfficeLlmException('UPSTREAM', 'A resposta da OpenAI foi interrompida.');
        }
    }

    /** @param array<string, mixed> $error */
    private static function error(int $status, array $error): OfficeLlmException
    {
        $code = (string) ($error['code'] ?? '');
        $detail = 'A OpenAI recusou o pedido (HTTP '.$status.($code !== '' ? ", $code" : '').').';

        return match (true) {
            $code === 'subscription_sharing_usage_limit_exceeded' => new OfficeLlmException('LIMIT', $detail, 'Você atingiu o limite de uso do seu plano do ChatGPT. Espere a renovação dele ou, para voltar à Orvya IA, desconecte em Configurações › Integrações › ChatGPT.'),
            $code === 'subscription_sharing_user_not_eligible' => new OfficeLlmException('REQUEST', $detail, 'Seu plano do ChatGPT não permite usar a conta em outros aplicativos. Para voltar à Orvya IA, desconecte em Configurações › Integrações › ChatGPT.'),
            $status === 401 || $code === 'subscription_sharing_invalid_user' => new OfficeLlmException('AUTH', $detail, 'Conecte o ChatGPT de novo em Configurações › Integrações.'),
            $status === 429 => new OfficeLlmException('LIMIT', $detail, 'O ChatGPT está com pedidos demais agora. Tente de novo em alguns minutos.'),
            $status >= 500 => new OfficeLlmException('UPSTREAM', $detail),
            default => new OfficeLlmException('REQUEST', $detail, 'O ChatGPT não conseguiu atender a este pedido.'),
        };
    }
}
