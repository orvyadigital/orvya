<?php

use App\Modules\Agreements\AgreementsController as A;
use Illuminate\Support\Facades\Route;

Route::get('agreements/settings', [A::class, 'settings']);
Route::patch('agreements/settings', [A::class, 'update']);
Route::post('agreements/settings/key', [A::class, 'createKey']);
Route::delete('agreements/settings/key', [A::class, 'revokeKey']);
Route::post('agreements/settings/webhook-secret', [A::class, 'createWebhookSecret']);
Route::get('agreements/authorizations', [A::class, 'pending']);
Route::post('agreements/authorizations/{id}/decide', [A::class, 'decide']);
Route::post('agreements/authorizations/{id}/revoke', [A::class, 'revoke']);
Route::get('agreements/matters/{id}', [A::class, 'matter']);
Route::patch('agreements/matters/{id}/debtor-lawyer', [A::class, 'debtorLawyer']);
Route::post('agreements/matters/{id}/authorizations', [A::class, 'grant']);
