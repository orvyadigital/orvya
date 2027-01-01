<?php

namespace App\Modules\WhatsApp;

use App\Core\Http\Attributes\AllowReadOnly;
use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequireOffice;
use App\Core\Http\Attributes\RequirePlanFunction;
use App\Core\Http\Controller;
use App\Modules\Alerts\WebPushClient;
use Symfony\Component\HttpKernel\Exception\HttpException;

/** Conversas do WhatsApp no CRM. Quem vê cada número é conferido no serviço ({@see WhatsAppAccess}). */
#[RequirePlanFunction('whatsapp')]
class ConversationsController extends Controller
{
    public function __construct(
        private ConversationsService $svc,
        private SendService $sender,
        private MediaService $media,
        private TemplatesService $templates,
        private ReplyAssistant $assistant,
        private Transcriber $transcriber,
        private WhatsAppAccess $access,
        private ConversationActions $actions,
        private BrowserPush $push,
        private ConversationLog $log,
    ) {}

    public function callAction($method, $parameters)
    {
        $this->access->assertAvailable();

        return parent::callAction($method, $parameters);
    }

    public function summary()
    {
        return $this->svc->summary();
    }

    public function list()
    {
        return $this->svc->list($this->query(Schemas::listQuery()));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function start()
    {
        return $this->svc->start($this->body(Schemas::start()));
    }

    public function get(string $id)
    {
        return $this->svc->get($id);
    }

    #[RequireOffice('records.create')]
    public function update(string $id)
    {
        return $this->svc->update($id, $this->body(Schemas::conversation()));
    }

    #[AllowReadOnly]
    #[HttpCode(204)]
    public function read(string $id)
    {
        $this->svc->read($id);
    }

    /** Só da própria pessoa: vale também para quem tem acesso só de leitura. */
    #[AllowReadOnly]
    public function state(string $id)
    {
        $this->actions->state($id, $this->body(Schemas::state()));

        return $this->svc->get($id);
    }

    public function events(string $id)
    {
        return $this->log->items($id);
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function note(string $id)
    {
        $b = $this->body(Schemas::note());

        return $this->log->note($id, $b['body'], $b['mentionIds'] ?? []);
    }

    #[RequireOffice('records.create')]
    #[HttpCode(204)]
    public function deleteNote(string $id)
    {
        $this->log->remove($id);
    }

    #[RequireOffice('records.create')]
    public function lists(string $id)
    {
        $this->actions->lists($id, $this->body(Schemas::lists())['tagIds']);

        return $this->svc->get($id);
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function block(string $id)
    {
        $this->actions->block($id, $this->body(Schemas::block())['blocked']);

        return $this->svc->get($id);
    }

    /** Limpar e apagar tiram o histórico de todo o escritório: só administradores e coordenadores. */
    #[RequireOffice('records.editOthers')]
    #[HttpCode(204)]
    public function clear(string $id)
    {
        $this->actions->clear($id);
    }

    #[RequireOffice('records.editOthers')]
    #[HttpCode(204)]
    public function destroy(string $id)
    {
        $this->actions->delete($id);
    }

    public function pushKey()
    {
        return ['publicKey' => app(WebPushClient::class)->publicKey()];
    }

    #[AllowReadOnly]
    #[HttpCode(204)]
    public function pushSubscribe()
    {
        $this->push->subscribe($this->body(Schemas::push()));
    }

    #[AllowReadOnly]
    #[HttpCode(204)]
    public function pushRemove()
    {
        $this->push->unsubscribe($this->body(Schemas::pushEndpoint())['endpoint']);
    }

    #[AllowReadOnly]
    #[HttpCode(204)]
    public function pushTest()
    {
        $this->push->test($this->body(Schemas::pushEndpoint())['endpoint']);
    }

    /** Foto do perfil, nos números conectados por QR Code. */
    public function photo(string $id)
    {
        return $this->media->photo($id);
    }

    public function people(string $id)
    {
        return $this->svc->people($id);
    }

    public function messages(string $id)
    {
        $q = $this->query(Schemas::messagesQuery());

        return $this->svc->messages($id, $q['before'] ?? null, isset($q['notices']));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function text(string $id)
    {
        return $this->svc->message($this->sender->text($id, $this->body(Schemas::text())));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function file(string $id)
    {
        $b = $this->body(Schemas::file());
        $file = $this->uploaded('file', OutgoingFile::MAX_BYTES) ?? throw new HttpException(400, 'Envie um arquivo.');

        return $this->svc->message($this->sender->attachment($id, $b, $file->buffer, $file->originalname));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function document(string $id)
    {
        return $this->svc->message($this->sender->document($id, $this->body(Schemas::document())));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function voice(string $id)
    {
        $b = $this->body(Schemas::file());
        $file = $this->uploaded('file', 10 * 1024 * 1024) ?? throw new HttpException(400, 'Envie a gravação.');

        return $this->svc->message($this->sender->voice($id, $b, $file->buffer));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function template(string $id)
    {
        return $this->svc->message($this->sender->template($id, $this->body(Schemas::sendTemplate())));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function forward(string $id)
    {
        return $this->svc->message($this->sender->forward($id, $this->body(Schemas::forward())));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function react(string $id)
    {
        return $this->svc->message($this->sender->react($id, $this->body(Schemas::reaction())['emoji']));
    }

    #[RequireOffice('records.create')]
    #[HttpCode(200)]
    public function suggest(string $id)
    {
        return $this->assistant->suggest($id);
    }

    #[HttpCode(200)]
    public function fill(string $id)
    {
        return $this->svc->fill($id, $this->body(Schemas::fill())['body']);
    }

    public function media(string $id)
    {
        return $this->media->response($id, request()->query('download') === '1');
    }

    #[RequireOffice('records.create')]
    #[HttpCode(204)]
    public function retryMedia(string $id)
    {
        $this->media->retry($id);
    }

    #[RequireOffice('records.create')]
    #[HttpCode(204)]
    public function transcribe(string $id)
    {
        $this->transcriber->request($this->media->visible($id));
    }

    public function templates(string $id)
    {
        return $this->templates->list($id, request()->query('refresh') === '1');
    }

    #[RequireOffice('admin.access')]
    public function createTemplate(string $id)
    {
        return $this->templates->create($id, $this->body(Schemas::template()));
    }

    #[RequireOffice('admin.access')]
    #[HttpCode(204)]
    public function deleteTemplate(string $id, string $templateId)
    {
        $this->templates->delete($id, $templateId);
    }
}
