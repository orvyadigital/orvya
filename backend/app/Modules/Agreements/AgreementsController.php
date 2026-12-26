<?php

namespace App\Modules\Agreements;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequireOffice;
use App\Core\Http\Controller;
use App\Core\Validation\Z;

/** Acordos pelo WhatsApp no app: o processo, as autorizações e a configuração. */
class AgreementsController extends Controller
{
    public function __construct(private AgreementOffice $office, private AgreementAuthorizations $authorizations) {}

    public function matter(string $id)
    {
        return $this->office->matter($id);
    }

    public function debtorLawyer(string $id)
    {
        return $this->office->markDebtorLawyer($id, $this->body(Z::object(['debtorHasLawyer' => Z::boolean()]))['debtorHasLawyer']);
    }

    public function pending()
    {
        $this->office->settings();

        return $this->authorizations->pending();
    }

    public function grant(string $id)
    {
        return $this->authorizations->grant($this->office->settings(), $id, $this->body(Schemas::grant()));
    }

    #[HttpCode(200)]
    public function decide(string $id)
    {
        return $this->authorizations->decide($this->office->settings(), $id, $this->body(Schemas::decision()));
    }

    #[HttpCode(200)]
    public function revoke(string $id)
    {
        return $this->authorizations->revoke($id);
    }

    #[RequireOffice('admin.access')]
    public function settings()
    {
        return $this->office->view();
    }

    #[RequireOffice('admin.access')]
    public function update()
    {
        return $this->office->update($this->body(Schemas::settings()));
    }

    #[RequireOffice('admin.access')]
    public function createKey()
    {
        return $this->office->createKey();
    }

    #[RequireOffice('admin.access')]
    public function revokeKey()
    {
        return $this->office->revokeKey();
    }

    #[RequireOffice('admin.access')]
    public function createWebhookSecret()
    {
        return $this->office->createWebhookSecret();
    }
}
