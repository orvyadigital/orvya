<?php

namespace App\Modules\Agreements;

use App\Core\Http\Controller;
use App\Core\Validation\Z;

/** Acordos pelo WhatsApp no app: marcação do processo, configuração e autorizações. */
class AgreementsController extends Controller
{
    public function __construct(private AgreementOffice $office) {}

    public function debtorLawyer(string $id)
    {
        return $this->office->markDebtorLawyer($id, $this->body(Z::object(['debtorHasLawyer' => Z::boolean()]))['debtorHasLawyer']);
    }
}
