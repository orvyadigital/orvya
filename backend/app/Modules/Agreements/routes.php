<?php

use App\Modules\Agreements\AgreementsController as A;
use Illuminate\Support\Facades\Route;

Route::patch('agreements/matters/{id}/debtor-lawyer', [A::class, 'debtorLawyer']);
