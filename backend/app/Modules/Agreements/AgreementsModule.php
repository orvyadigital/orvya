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
            $this->commands([DiscardAgreementCommand::class, PrepareAgreementsCommand::class]);
        }
        $jobs = $this->app->make(JobsService::class);
        $steps = fn (): AgreementSteps => $this->app->make(AgreementSteps::class);
        $jobs->register(AgreementSteps::JOB, static fn (array $d) => $steps()->advance($d['id']));
        $jobs->register(AgreementEvents::JOB, fn (array $d) => $this->app->make(AgreementEvents::class)->deliver($d['id']));
        $jobs->cron('agreements.notify.due', '* * * * *', fn () => $this->app->make(AgreementEvents::class)->deliverDue());
        $jobs->cron(AgreementSteps::CRON, '*/5 * * * *', static fn () => $steps()->resume());
    }
}
