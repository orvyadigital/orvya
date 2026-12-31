<?php

use App\Modules\Messages\MessagesController as M;
use Illuminate\Support\Facades\Route;

Route::get('message-templates', [M::class, 'templates']);
Route::post('message-templates', [M::class, 'createTemplate']);
Route::put('message-templates/{id}', [M::class, 'updateTemplate']);
Route::delete('message-templates/{id}', [M::class, 'removeTemplate']);

// POST também na edição: vai como multipart, por causa do anexo.
Route::get('quick-replies', [M::class, 'quickReplies']);
Route::post('quick-replies', [M::class, 'createQuickReply']);
Route::post('quick-replies/{id}', [M::class, 'updateQuickReply']);
Route::delete('quick-replies/{id}', [M::class, 'removeQuickReply']);
Route::get('quick-replies/{id}/file', [M::class, 'quickReplyFile']);

Route::get('messages', [M::class, 'list']);
Route::get('messages/context', [M::class, 'context']);

// "Enviar mensagem" saiu da web e do código dos aplicativos em 31/12/2026: só os já instalados ainda usam estas quatro.
Route::post('messages/render', [M::class, 'render']);
Route::post('messages/email', [M::class, 'email']);
Route::post('messages/whatsapp', [M::class, 'whatsapp']);
Route::post('messages/opt-in', [M::class, 'optIn']);
