<?php

use App\Modules\WhatsApp\ConnectionsController as N;
use App\Modules\WhatsApp\ConversationsController as C;
use App\Modules\WhatsApp\GroupsController as G;
use App\Modules\WhatsApp\Qr\QrController as Q;
use App\Modules\WhatsApp\WebhookController as W;
use Illuminate\Support\Facades\Route;

// Números do escritório (administradores).
Route::get('whatsapp/connections', [N::class, 'overview']);
Route::post('whatsapp/connections', [N::class, 'connect']);
Route::patch('whatsapp/connections/{id}', [N::class, 'update']);
Route::post('whatsapp/connections/{id}/register', [N::class, 'register']);
Route::delete('whatsapp/connections/{id}', [N::class, 'disconnect']);
Route::delete('whatsapp/connections/{id}/inbox', [N::class, 'destroy']);

// Conectar por QR Code: o pareamento, até o número aparecer em `connections`.
Route::post('whatsapp/qr', [Q::class, 'start']);
Route::get('whatsapp/qr/{id}', [Q::class, 'poll']);
Route::post('whatsapp/qr/{id}/code', [Q::class, 'code']);
Route::delete('whatsapp/qr/{id}', [Q::class, 'cancel']);

// Modelos aprovados pela Meta, por número.
Route::get('whatsapp/connections/{id}/templates', [C::class, 'templates']);
Route::post('whatsapp/connections/{id}/templates', [C::class, 'createTemplate']);
Route::delete('whatsapp/connections/{id}/templates/{templateId}', [C::class, 'deleteTemplate']);

// Conversas (CRM › WhatsApp).
Route::get('whatsapp/summary', [C::class, 'summary']);
Route::get('whatsapp/conversations', [C::class, 'list']);
Route::post('whatsapp/conversations', [C::class, 'start']);
Route::get('whatsapp/conversations/{id}', [C::class, 'get']);
Route::patch('whatsapp/conversations/{id}', [C::class, 'update']);
Route::post('whatsapp/conversations/{id}/read', [C::class, 'read']);
Route::patch('whatsapp/conversations/{id}/state', [C::class, 'state']);
// Registro da conversa, só para a equipe: notas internas e o que foi feito.
Route::get('whatsapp/conversations/{id}/events', [C::class, 'events']);
Route::post('whatsapp/conversations/{id}/notes', [C::class, 'note']);
Route::delete('whatsapp/notes/{id}', [C::class, 'deleteNote']);
Route::put('whatsapp/conversations/{id}/lists', [C::class, 'lists']);
Route::post('whatsapp/conversations/{id}/block', [C::class, 'block']);
Route::post('whatsapp/conversations/{id}/clear', [C::class, 'clear']);
Route::delete('whatsapp/conversations/{id}', [C::class, 'destroy']);
Route::get('whatsapp/conversations/{id}/photo', [C::class, 'photo']);
Route::get('whatsapp/conversations/{id}/people', [C::class, 'people']);
Route::get('whatsapp/conversations/{id}/messages', [C::class, 'messages']);
Route::post('whatsapp/conversations/{id}/messages', [C::class, 'text']);
Route::post('whatsapp/conversations/{id}/files', [C::class, 'file']);
Route::post('whatsapp/conversations/{id}/document', [C::class, 'document']);
Route::post('whatsapp/conversations/{id}/voice', [C::class, 'voice']);
Route::post('whatsapp/conversations/{id}/template', [C::class, 'template']);
Route::post('whatsapp/conversations/{id}/forward', [C::class, 'forward']);
Route::post('whatsapp/conversations/{id}/suggest', [C::class, 'suggest']);
Route::post('whatsapp/conversations/{id}/fill', [C::class, 'fill']);
Route::get('whatsapp/messages/{id}/media', [C::class, 'media']);
Route::post('whatsapp/messages/{id}/media/retry', [C::class, 'retryMedia']);
Route::post('whatsapp/messages/{id}/reaction', [C::class, 'react']);
Route::post('whatsapp/messages/{id}/transcribe', [C::class, 'transcribe']);

// Grupos, nos números por QR Code.
Route::post('whatsapp/groups', [G::class, 'create']);
Route::get('whatsapp/conversations/{id}/group', [G::class, 'get']);
Route::patch('whatsapp/conversations/{id}/group', [G::class, 'update']);
Route::post('whatsapp/conversations/{id}/group/photo', [G::class, 'photo']);
Route::delete('whatsapp/conversations/{id}/group/photo', [G::class, 'removePhoto']);
Route::post('whatsapp/conversations/{id}/group/people', [G::class, 'add']);
Route::post('whatsapp/conversations/{id}/group/person', [G::class, 'person']);
Route::get('whatsapp/conversations/{id}/group/requests', [G::class, 'requests']);
Route::post('whatsapp/conversations/{id}/group/requests', [G::class, 'answer']);
Route::get('whatsapp/conversations/{id}/group/link', [G::class, 'link']);
Route::post('whatsapp/conversations/{id}/group/link', [G::class, 'renewLink']);
Route::post('whatsapp/conversations/{id}/group/leave', [G::class, 'leave']);
Route::get('whatsapp/messages/{id}/receipts', [G::class, 'receipts']);

// Notificações do navegador.
Route::get('whatsapp/push', [C::class, 'pushKey']);
Route::post('whatsapp/push', [C::class, 'pushSubscribe']);
Route::post('whatsapp/push/remove', [C::class, 'pushRemove']);
Route::post('whatsapp/push/test', [C::class, 'pushTest']);

// Eventos da Meta (todos os escritórios no mesmo endereço).
Route::get('webhooks/whatsapp', [W::class, 'verify']);
Route::post('webhooks/whatsapp', [W::class, 'receive']);

// Eventos dos números conectados por QR Code, vindos da rede interna.
Route::post('webhooks/whatsapp-qr', [W::class, 'receiveQr']);
