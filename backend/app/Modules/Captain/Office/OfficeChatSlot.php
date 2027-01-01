<?php

namespace App\Modules\Captain\Office;

use App\Core\Errors\Errors;
use Illuminate\Contracts\Cache\Lock;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * Vagas das respostas do chat. Cada resposta ocupa um processo do PHP por até alguns minutos; sem limite, poucas
 * conversas ao mesmo tempo tomariam todos, e o sistema pararia para todo mundo. O chat usa no máximo metade dos processos
 * das requisições comuns (`PHP_FPM_MAX_CHILDREN`, infra/php/www.conf), e quem passa disso recebe o aviso na hora.
 */
final class OfficeChatSlot
{
    /** Pouco acima do tempo máximo de uma requisição (310 s): a vaga de um processo que morreu volta sozinha. */
    private const TTL = 330;

    private function __construct(private ?Lock $lock) {}

    public static function limit(): int
    {
        return max(1, intdiv((int) (getenv('PHP_FPM_MAX_CHILDREN') ?: 8), 2));
    }

    /** Pede antes de gravar qualquer coisa: sem vaga, a pergunta volta para a pessoa como estava. */
    public static function take(): self
    {
        for ($i = 1, $limit = self::limit(); $i <= $limit; $i++) {
            $lock = Cache::lock('captain:chat-slot:'.$i, self::TTL);
            if ($lock->get()) {
                return new self($lock);
            }
        }

        throw Errors::rateLimited('O Orvya IA está respondendo a muitas conversas agora. Aguarde um pouco e tente de novo.');
    }

    public function release(): void
    {
        $lock = $this->lock;
        $this->lock = null;
        try {
            $lock?->release();
        } catch (Throwable) {
            // A vaga expira sozinha.
        }
    }

    /** O pedido recusado depois da vaga (um campo inválido) não chega à resposta que a liberaria. */
    public function __destruct()
    {
        $this->release();
    }
}
