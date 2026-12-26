<?php

namespace App\Modules\Agreements;

use App\Core\Jobs\JobsService;
use Illuminate\Support\ServiceProvider;

/** Acordos de pagamento pelo assistente de WhatsApp do escritório. */
class AgreementsModule extends ServiceProvider
{
    public function boot(): void
    {
        if ($this->app->runningInConsole()) {
            $this->commands([PrepareAgreementsCommand::class]);
        }
        $jobs = $this->app->make(JobsService::class);
        $steps = fn (): AgreementSteps => $this->app->make(AgreementSteps::class);
        $jobs->register(AgreementSteps::JOB, static fn (array $d) => $steps()->advance($d['id']));
        $jobs->cron(AgreementSteps::CRON, '*/5 * * * *', static fn () => $steps()->resume());
    }
}
