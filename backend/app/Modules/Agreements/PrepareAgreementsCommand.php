<?php

namespace App\Modules\Agreements;

use App\Models\Tenant;
use Illuminate\Console\Command;

/** Libera a tela de acordos pelo WhatsApp a um escritório, com tudo desligado: a chave e os limites ficam com o administrador dele. */
class PrepareAgreementsCommand extends Command
{
    protected $signature = 'agreements:prepare {tenant : Id do escritório}';

    protected $description = 'Prepara os acordos pelo WhatsApp de um escritório, desligados';

    public function handle(AgreementSettingsService $settings): int
    {
        $tenant = Tenant::admin()->whereNull('deletedAt')->find((string) $this->argument('tenant'));
        if (! $tenant) {
            $this->error('Escritório não encontrado.');

            return self::FAILURE;
        }
        $settings->prepare($tenant->id);
        $this->info('Pronto. Tudo está desligado: o administrador gera a chave e liga em Configurações › Acordos pelo WhatsApp.');

        return self::SUCCESS;
    }
}
