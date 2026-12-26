<?php

use App\Modules\Agreements\AgreementFilesController;
use App\Modules\Agreements\AgreementToolsController;
use App\Modules\SupportMcp\AtendeToolsController;
use Illuminate\Support\Facades\Route;

// Ferramentas do assistente do atende.orvya.net (Libredesk), uma rota por ferramenta, em /api/atende/ferramentas (fora do
// /api/v1 dos aplicativos). Sem ATENDE_TOOLS_TOKEN_HASH, respondem 404.
Route::get('atende/ferramentas', [AtendeToolsController::class, 'index']);
// As de acordo têm chave própria, de cada escritório, e vêm antes da rota geral. O parâmetro tem outro nome porque o Laravel
// guarda uma rota só por endereço.
Route::post('atende/ferramentas/{agreementTool}', [AgreementToolsController::class, 'call'])->where('agreementTool', 'fl_[a-z_]{1,57}');
Route::get('atende/arquivos/{id}', [AgreementFilesController::class, 'show'])->where('id', '[A-Za-z0-9_-]{1,60}');
Route::post('atende/ferramentas/{name}', [AtendeToolsController::class, 'call'])->where('name', '[a-z_]{1,60}');
