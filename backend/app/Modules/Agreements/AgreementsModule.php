<?php

namespace App\Modules\Agreements;

use Illuminate\Support\ServiceProvider;

/** Acordos de pagamento pelo assistente de WhatsApp do escritório. */
class AgreementsModule extends ServiceProvider
{
    public function boot(): void
    {
        if ($this->app->runningInConsole()) {
            $this->commands([PrepareAgreementsCommand::class]);
        }
    }
}
