<?php

namespace App\Modules\Superadmin\System;

/**
 * Pasta compartilhada entre a aplicação (contêiner sem privilégios) e os agentes que rodam no servidor como root,
 * disparados pelo systemd quando um pedido aparece (scripts/install-host-agents.sh):
 *
 * - deploy/: troca de versão (scripts/deploy-agent.sh);
 * - host/: nome do host e servidores DNS (scripts/host-agent.sh).
 *
 * Em backup/last-verified, a data do arquivo é a da última cópia conferida (scripts/backup/orvya-backup.sh).
 *
 * A aplicação só grava pedidos e lê situação e log; o agente valida de novo e nunca executa o conteúdo do pedido.
 */
class HostBridge
{
    public function __construct(protected ?string $baseDir = null) {}

    public function dir(string $sub = ''): string
    {
        $base = $this->baseDir ?? (config('orvya.host_bridge_dir') ?: storage_path('app/host-bridge'));

        return rtrim($base, '/').($sub !== '' ? '/'.ltrim($sub, '/') : '');
    }

    /**
     * O agente só escreve na situação ao começar e ao terminar, e o systemd o encerra no limite de tempo: passado dele, com
     * folga, quem ficou "em andamento" parou no meio e não pode prender o painel.
     */
    public function silent(string $statusFile, int $minutes): bool
    {
        return (int) @filemtime($statusFile) < time() - $minutes * 60;
    }
}
