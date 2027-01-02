<?php

use App\Modules\Captain\CaptainController as C;
use App\Modules\Captain\Chatgpt\ChatgptAdminController as GA;
use App\Modules\Captain\Chatgpt\ChatgptController as G;
use App\Modules\Captain\Claude\ClaudeController as CL;
use App\Modules\Captain\Knowledge\KnowledgeController as K;
use App\Modules\Captain\LegalBase\LegalBaseController as LB;
use App\Modules\Captain\Office\OfficeAdminController as OA;
use App\Modules\Captain\Office\OfficeController as O;
use App\Modules\Captain\Tools\ToolsController as T;
use Illuminate\Support\Facades\Route;

// Super Admin › Orvya IA › Configurações: a chave de API do Claude que todo o Orvya IA usa.
Route::prefix('superadmin/captain')->group(function () {
    Route::get('settings', [C::class, 'settingsView']);
    Route::put('settings', [C::class, 'saveSettings']);
    Route::post('settings/test', [C::class, 'testSettings']);
    Route::post('settings/subscription/test', [C::class, 'testSubscription']);
});

// ChatGPT de cada pessoa: responde no lugar do Orvya IA para quem conectou a própria conta.
Route::prefix('chatgpt')->group(function () {
    Route::get('status', [G::class, 'status']);
    Route::post('connect', [G::class, 'connect']);
    Route::get('callback', [G::class, 'callback']);
    Route::delete('connection', [G::class, 'disconnect']);
    Route::get('models', [G::class, 'models']);
    Route::put('model', [G::class, 'setModel']);
});

// Assinatura do Claude do escritório: o administrador conecta com o `claude setup-token`, na janela do Claude.
Route::prefix('captain/claude')->group(function () {
    Route::get('connection', [CL::class, 'status']);
    Route::post('connection/start', [CL::class, 'start']);
    Route::delete('connection/start', [CL::class, 'cancel']);
    Route::post('connection/code', [CL::class, 'finish']);
    Route::delete('connection', [CL::class, 'disconnect']);
});

Route::prefix('superadmin/integrations/chatgpt')->group(function () {
    Route::get('', [GA::class, 'view']);
    Route::put('', [GA::class, 'save']);
    Route::put('enabled', [GA::class, 'enabled']);
    Route::delete('', [GA::class, 'remove']);
    Route::post('test', [GA::class, 'test']);
});

// Super Admin › Orvya IA: política (rotas, preços, créditos por plano), consumo por escritório e gasto por rota.
Route::prefix('superadmin/captain/offices')->group(function () {
    Route::get('policy', [OA::class, 'policy']);
    Route::put('policy', [OA::class, 'savePolicy']);
    Route::post('models/refresh', [OA::class, 'refreshModels']);
    Route::get('', [OA::class, 'offices']);
});

// Super Admin › Orvya IA › Base jurídica: versões da base comum a todos os escritórios, envio, ativação e orçamentos.
Route::prefix('superadmin/captain/legal-base')->group(function () {
    Route::get('', [LB::class, 'view']);
    Route::post('preview', [LB::class, 'preview']);
    Route::post('versions', [LB::class, 'upload']);
    Route::post('rollback', [LB::class, 'rollback']);
    Route::put('settings', [LB::class, 'saveSettings']);
    Route::get('versions/{id}/sections', [LB::class, 'sections']);
    Route::post('versions/{id}/activate', [LB::class, 'activate']);
    Route::get('sections/{id}', [LB::class, 'section']);
});

// Orvya IA no app do escritório: situação, preferências (administradores), tarefas, Copilot e o chat.
Route::prefix('captain')->group(function () {
    Route::get('status', [O::class, 'status']);
    Route::get('account', [O::class, 'view']);
    Route::put('account', [O::class, 'save']);
    Route::get('usage', [O::class, 'usage']);
    Route::get('legal-base', [O::class, 'legalBase']);
    Route::post('tasks/rewrite', [O::class, 'rewrite']);
    Route::post('tasks/publications/{id}', [O::class, 'publication']);
    Route::post('tasks/matters/{id}', [O::class, 'matter']);
    Route::post('tasks/contacts/{id}', [O::class, 'contact']);
    Route::get('contacts/{id}/insights', [O::class, 'contactInsights']);
    // Triagem guardada das publicações (automática ou pelo botão), lida sem gastar resposta.
    Route::get('publications/triage', [O::class, 'triageList']);
    Route::get('publications/{id}/triage', [O::class, 'triage']);
    Route::post('copilot', [O::class, 'ask']);
    // Chat do Orvya IA (página "Perguntar ao Orvya IA"): conversas da pessoa, @ e a resposta em tempo real.
    Route::get('chat/config', [O::class, 'chatConfig']);
    Route::get('chat/mentions', [O::class, 'mentions']);
    Route::post('chat/messages', [O::class, 'sendChat']);
    Route::post('chat/messages/{id}/decide', [O::class, 'decideChat']);
    Route::put('chat/messages/{id}/proposals/{position}', [O::class, 'markProposal']);
    // Arquivos e minutas que o Orvya IA criou nas conversas da pessoa.
    Route::get('chat/documents', [O::class, 'chatDocuments']);
    // Arquivos que o Orvya IA gerou no chat: baixar (só quem pediu) e salvar nos documentos do Orvya.
    Route::get('chat/files/{token}', [O::class, 'chatFile']);
    Route::post('chat/files/{token}/save', [O::class, 'saveChatFile']);
    Route::get('chats', [O::class, 'chats']);
    Route::get('chats/{id}', [O::class, 'chat']);
    Route::patch('chats/{id}', [O::class, 'updateChat']);
    Route::delete('chats/{id}', [O::class, 'removeChat']);
    Route::post('chats/{id}/stop', [O::class, 'stopChat']);
});

// Base de conhecimento do Orvya IA (administradores do escritório): assistentes, cenários, documentos e as perguntas e
// respostas que o Orvya IA procura por semelhança.
Route::prefix('captain/knowledge')->group(function () {
    Route::get('assistants', [K::class, 'assistants']);
    Route::post('assistants', [K::class, 'createAssistant']);
    Route::patch('assistants/{id}', [K::class, 'updateAssistant']);
    Route::post('assistants/{id}/default', [K::class, 'setDefaultAssistant']);
    Route::delete('assistants/{id}', [K::class, 'removeAssistant']);

    Route::get('assistants/{assistantId}/scenarios', [K::class, 'scenarios']);
    Route::post('assistants/{assistantId}/scenarios', [K::class, 'createScenario']);
    Route::patch('scenarios/{id}', [K::class, 'updateScenario']);
    Route::delete('scenarios/{id}', [K::class, 'removeScenario']);

    Route::get('assistants/{assistantId}/documents', [K::class, 'documents']);
    Route::post('assistants/{assistantId}/documents', [K::class, 'createDocument']);
    Route::patch('documents/{id}', [K::class, 'updateDocument']);
    Route::post('documents/{id}/reindex', [K::class, 'reindexDocument']);
    Route::delete('documents/{id}', [K::class, 'removeDocument']);

    Route::get('assistants/{assistantId}/responses', [K::class, 'responses']);
    Route::post('assistants/{assistantId}/responses', [K::class, 'createResponse']);
    Route::patch('responses/{id}', [K::class, 'updateResponse']);
    Route::post('responses/{id}/approve', [K::class, 'approveResponse']);
    Route::post('responses/{id}/reject', [K::class, 'rejectResponse']);
    Route::delete('responses/{id}', [K::class, 'removeResponse']);
});

// Ferramentas do Orvya IA (administradores do escritório): ferramentas próprias, servidores MCP com as ferramentas
// aprovadas, o Playground e as execuções que esperam confirmação.
Route::prefix('captain/tools')->group(function () {
    Route::get('assistants/{assistantId}/custom', [T::class, 'tools']);
    Route::post('assistants/{assistantId}/custom', [T::class, 'createTool']);
    Route::patch('custom/{id}', [T::class, 'updateTool']);
    Route::post('custom/{id}/test', [T::class, 'testTool']);
    Route::delete('custom/{id}', [T::class, 'removeTool']);

    Route::get('assistants/{assistantId}/mcp', [T::class, 'servers']);
    Route::post('assistants/{assistantId}/mcp', [T::class, 'createServer']);
    Route::patch('mcp/{id}', [T::class, 'updateServer']);
    Route::post('mcp/{id}/refresh', [T::class, 'refreshServer']);
    Route::get('mcp/{id}/tools', [T::class, 'serverTools']);
    Route::delete('mcp/{id}', [T::class, 'removeServer']);
    Route::patch('mcp/tools/{id}', [T::class, 'approveServerTool']);
});

// Playground e execuções do Orvya IA.
Route::prefix('captain')->group(function () {
    Route::post('playground', [T::class, 'play']);
    Route::get('runs/{id}', [T::class, 'run']);
    Route::post('runs/{id}/resume', [T::class, 'resumeRun']);
    Route::post('runs/{id}/cancel', [T::class, 'cancelRun']);
});
