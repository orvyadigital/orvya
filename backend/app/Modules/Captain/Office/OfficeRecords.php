<?php

namespace App\Modules\Captain\Office;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\AppError;
use App\Core\Http\Controller;
use App\Core\Services\FeatureAccess;
use App\Core\Shared\Permissions;
use App\Core\Shared\Schemas\Documents as DocumentSchemas;
use App\Core\Shared\Schemas\Publications as PublicationSchemas;
use App\Core\Shared\Validators;
use App\Core\Support\Js;
use App\Models\Consultation;
use App\Models\ConsultationNote;
use App\Models\Contact;
use App\Models\Document;
use App\Models\Matter;
use App\Models\MatterParty;
use App\Models\Publication;
use App\Models\StakeholderRole;
use App\Models\Tag;
use App\Modules\Activities\ActivityUtils;
use App\Modules\Comments\CommentsService;
use App\Modules\Comments\Schemas as CommentSchemas;
use App\Modules\Consultations\ConsultationsService;
use App\Modules\Consultations\Schemas as ConsultationSchemas;
use App\Modules\Documents\DocumentsService;
use App\Modules\Matters\MattersService;
use App\Modules\Matters\Schemas as MatterSchemas;
use App\Modules\Publications\PublicationRules;
use App\Modules\Publications\PublicationsService;
use App\Modules\Tags\Schemas as TagSchemas;
use App\Modules\Tags\TagsService;
use Throwable;

/**
 * Os vínculos e os registros que o Orvya IA altera além da ficha: as partes do processo (vincular um contato, mudar a
 * qualificação, tirar), as etiquetas, os comentários, os atendimentos, a triagem das publicações e os dados dos documentos.
 *
 * O caminho é o de {@see OfficeWrites}: `prepare` confere e monta o cartão, `apply` grava depois do OK da pessoa, pelos
 * mesmos serviços da tela e com as permissões dela. O que é de processo em segredo de justiça fica de fora.
 */
final class OfficeRecords
{
    use OfficeToolkit;

    public const READ_TOOLS = ['buscar_atendimentos', 'ver_atendimento', 'listar_etiquetas'];

    public const WRITE_TOOLS = [
        'editar_partes', 'etiquetar', 'comentar', 'criar_atendimento', 'editar_atendimento', 'excluir_atendimento', 'tratar_publicacao', 'editar_documento', 'excluir_documento',
    ];

    public const READ_LABELS = ['buscar_atendimentos' => 'Buscando atendimentos', 'ver_atendimento' => 'Lendo o atendimento', 'listar_etiquetas' => 'Vendo as etiquetas'];

    public const WRITE_LABELS = [
        'editar_partes' => 'Preparando o vínculo', 'etiquetar' => 'Preparando as etiquetas', 'comentar' => 'Preparando o comentário', 'criar_atendimento' => 'Preparando o atendimento',
        'editar_atendimento' => 'Preparando a alteração', 'excluir_atendimento' => 'Preparando a exclusão', 'tratar_publicacao' => 'Preparando a publicação',
        'editar_documento' => 'Preparando a alteração', 'excluir_documento' => 'Preparando a exclusão',
    ];

    /** Registro que recebe etiqueta e comentário: argumento => [tipo nos serviços, página]. */
    private const ENTITIES = ['contato' => ['CONTACT', '/app/contacts/'], 'processo' => ['MATTER', '/app/matters/'], 'atendimento' => ['CONSULTATION', '/app/consultations/']];

    private const POLES = ['ativo' => 'ACTIVE', 'passivo' => 'PASSIVE', 'terceiro' => 'THIRD'];

    private const POLE_NAMES = ['ACTIVE' => 'Ativo', 'PASSIVE' => 'Passivo', 'THIRD' => 'Terceiro'];

    private const WAITING = ['cliente' => 'CLIENT', 'escritorio' => 'OFFICE', 'ninguem' => null];

    private const WAITING_NAMES = ['CLIENT' => 'O cliente', 'OFFICE' => 'O escritório', '' => 'Ninguém'];

    /** O que se faz com a publicação: argumento => [título do cartão, situação nova]. */
    private const PUBLICATION = [
        'vincular' => ['Vincular publicação ao processo', null], 'concluir' => ['Concluir publicação', 'Concluída'], 'dispensar' => ['Dispensar publicação', 'Dispensada'],
        'restaurar' => ['Restaurar publicação', 'Recebida'], 'excluir' => ['Excluir publicação que não é do escritório', 'Excluída'],
    ];

    private const PUBLICATION_STATUS = ['ASSIGNED' => 'Concluída', 'REJECTED' => 'Dispensada'];

    private const PAGE = 20;

    private const NOTES = 20;

    private const NOTE_CHARS = 3000;

    public function __construct(
        private MattersService $matters,
        private TagsService $tags,
        private CommentsService $comments,
        private ConsultationsService $consultations,
        private PublicationsService $publications,
        private DocumentsService $documents,
        private OfficePeople $people,
    ) {}

    public static function handlesRead(string $name): bool
    {
        return in_array($name, self::READ_TOOLS, true);
    }

    public static function handlesWrite(string $name): bool
    {
        return in_array($name, self::WRITE_TOOLS, true);
    }

    private static function publicationsOn(): bool
    {
        return Permissions::can(Ctx::member(), 'publications.access') && FeatureAccess::enabled('publications', Ctx::tenantId());
    }

    // ================================================================ definições

    /** @return list<array{name: string, description: string, schema: array<string, mixed>}> */
    public function readTools(): array
    {
        return [
            ['name' => 'buscar_atendimentos', 'description' => 'Atendimentos (conversas e reuniões com clientes registradas no Orvya) pelo assunto, cliente, processo ou situação (padrão: ativos). Devolve o total e até '.self::PAGE.', do registro mais recente para o mais antigo.', 'schema' => self::obj([
                'termo' => self::s('Texto do assunto'), 'contatoId' => self::s(), 'processoId' => self::s(), 'situacao' => self::choice(['ativos', 'encerrados', 'todos']),
            ])],
            ['name' => 'ver_atendimento', 'description' => 'Um atendimento pelo id: clientes, processo, responsável, etiquetas, de quem é a vez e os registros mais recentes.', 'schema' => self::obj(['id' => self::s()], ['id'])],
            ['name' => 'listar_etiquetas', 'description' => 'As etiquetas cadastradas, que valem para contatos, processos, atendimentos e conversas.', 'schema' => self::obj([])],
        ];
    }

    /** @return list<array{name: string, description: string, schema: array<string, mixed>}> */
    public function writeTools(): array
    {
        $entity = self::choice(array_keys(self::ENTITIES));
        $tools = [
            ['name' => 'editar_partes', 'description' => 'Vincula um contato a um processo e cuida das partes. id é o do processo. acao: "adicionar" vincula um contato (contatoId ou, se ele não existe, nome, que cria o contato), "alterar" muda a qualificação, o polo ou a marca de cliente de quem já é parte, "remover" tira a pessoa do processo sem apagar o contato. Cliente precisa de qualificacao.'.self::CONFIRM, 'schema' => self::obj([
                'id' => self::s('Id do processo'), 'acao' => self::choice(['adicionar', 'alterar', 'remover']), 'contatoId' => self::s(), 'nome' => self::s('Nome da pessoa, quando não há contatoId'),
                'qualificacao' => self::s('Ex.: Autor, Réu, Reclamante, Testemunha, Advogado'), 'polo' => self::choice(array_keys(self::POLES)), 'cliente' => self::flag('É cliente do escritório neste processo'), 'clientePrincipal' => self::flag(),
            ], ['id', 'acao'])],
            ['name' => 'etiquetar', 'description' => 'Põe e tira etiquetas de um contato, processo ou atendimento, pelo nome da etiqueta (listar_etiquetas). Nas conversas do WhatsApp, use editar_conversa.'.self::CONFIRM, 'schema' => self::obj(['tipo' => $entity, 'id' => self::s(), 'adicionar' => self::texts(), 'remover' => self::texts()], ['tipo', 'id'])],
            ['name' => 'comentar', 'description' => 'Escreve um comentário interno da equipe num contato, processo ou atendimento, em nome de quem pede. mencionar avisa colegas pelo nome.'.self::CONFIRM, 'schema' => self::obj(['tipo' => $entity, 'id' => self::s(), 'texto' => self::s(), 'mencionar' => self::texts()], ['tipo', 'id', 'texto'])],
            ['name' => 'criar_atendimento', 'description' => 'Abre um atendimento para um ou mais clientes, com o primeiro registro (o que foi tratado).'.self::CONFIRM, 'schema' => self::obj([
                'assunto' => self::s(), 'clienteIds' => self::texts('Ids dos contatos'), 'registro' => self::s(), 'processoId' => self::s(), 'responsavel' => self::s('Uma pessoa; sem ele, fica com quem pede'),
            ], ['assunto', 'clienteIds', 'registro'])],
            ['name' => 'editar_atendimento', 'description' => 'Altera um atendimento pelo id: mande só o que muda, tudo numa chamada só. processoId "nenhum" desvincula; registrar acrescenta um registro à linha do tempo; aguardando diz de quem é a vez; situacao encerra ou reabre.'.self::CONFIRM, 'schema' => self::obj([
                'id' => self::s(), 'assunto' => self::s(), 'adicionarClientes' => self::texts('Ids dos contatos'), 'removerClientes' => self::texts('Ids dos contatos'), 'processoId' => self::s(), 'responsavel' => self::s(),
                'registrar' => self::s(), 'aguardando' => self::choice(array_keys(self::WAITING)), 'situacao' => self::choice(['ativo', 'encerrado']),
            ], ['id'])],
            ['name' => 'excluir_atendimento', 'description' => 'Exclui um atendimento pelo id. Ele fica na lixeira por 30 dias.'.self::CONFIRM, 'schema' => self::obj(['id' => self::s()], ['id'])],
            ['name' => 'editar_documento', 'description' => 'Altera os dados de um documento pelo id (buscar_documentos): título, processo, contato e atendimento vinculados ("nenhum" desvincula), responsável e o compartilhamento com o cliente no portal. O conteúdo não muda.'.self::CONFIRM, 'schema' => self::obj([
                'id' => self::s(), 'titulo' => self::s(), 'processoId' => self::s(), 'contatoId' => self::s(), 'atendimentoId' => self::s(), 'responsavel' => self::s(), 'compartilharComCliente' => self::flag(),
            ], ['id'])],
            ['name' => 'excluir_documento', 'description' => 'Exclui um documento pelo id. Ele fica na lixeira por 30 dias.'.self::CONFIRM, 'schema' => self::obj(['id' => self::s()], ['id'])],
        ];
        if (self::publicationsOn()) {
            $tools[] = ['name' => 'tratar_publicacao', 'description' => 'Trata uma publicação pelo id. acao: "vincular" liga a um processo (processoId) sem concluir; "concluir" marca como tratada, no processo ligado ou em processoId; "dispensar" tira da lista sem providência; "restaurar" traz de volta a dispensada; "excluir" é só para a que chegou por engano, apaga o texto e não tem volta (cancelarAtividades=true cancela também as atividades abertas dela). Prazo da publicação se cria com criar_atividade.'.self::CONFIRM, 'schema' => self::obj([
                'id' => self::s(), 'acao' => self::choice(array_keys(self::PUBLICATION)), 'processoId' => self::s(), 'cancelarAtividades' => self::flag(),
            ], ['id', 'acao'])];
        }

        return $tools;
    }

    // ================================================================ leitura

    /** @param array<string, mixed> $in @return array<string, mixed> */
    public function read(string $name, array $in): array
    {
        try {
            return match ($name) {
                'buscar_atendimentos' => $this->searchConsultations($in),
                'ver_atendimento' => $this->showConsultation(self::str($in, 'id')),
                'listar_etiquetas' => ['etiquetas' => array_values(self::allTags())],
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function searchConsultations(array $in): array
    {
        $q = Consultation::query()->whereNull('deletedAt')->where(ActivityUtils::visibleConsultationWhere(Ctx::member()))->where(OfficeSecrecy::openConsultations());
        if (self::str($in, 'situacao') !== 'todos') {
            $q->where('status', self::str($in, 'situacao') === 'encerrados' ? 'CLOSED' : 'ACTIVE');
        }
        if (self::str($in, 'termo') !== '') {
            $q->whereRaw(Db::textLike('subject'), ['%'.Db::likeEscape(mb_substr(self::str($in, 'termo'), 0, 100)).'%']);
        }
        if (self::str($in, 'contatoId') !== '') {
            $q->whereRaw('? = ANY("clientIds")', [self::str($in, 'contatoId')]);
        }
        if (self::str($in, 'processoId') !== '') {
            $q->where('matterId', self::matterFor(self::str($in, 'processoId'))->id);
        }
        $total = (clone $q)->count();
        $rows = $q->orderByRaw('"lastNoteAt" DESC NULLS LAST')->orderByDesc('id')->limit(self::PAGE)->get();
        $names = Contact::query()->whereIn('id', $rows->flatMap(static fn (Consultation $c) => $c->clientIds ?? [])->unique()->values()->all())->pluck('name', 'id')->all();

        return [
            'total' => $total,
            'atendimentos' => $rows->map(fn (Consultation $c) => array_filter([
                'id' => $c->id, 'assunto' => $c->subject, 'clientes' => array_values(array_intersect_key($names, array_fill_keys($c->clientIds ?? [], true))), 'processo' => self::matterName($c->matterId),
                'responsavel' => $this->people->label($c->responsibleId, null), 'situacao' => $c->status === 'CLOSED' ? 'encerrado' : 'ativo', 'ultimoRegistro' => self::when($c->lastNoteAt),
            ], static fn ($v) => $v !== null))->all(),
            ...($total > self::PAGE ? ['aviso' => 'Mostrados os '.self::PAGE.' mais recentes: refine a busca para ver os outros.'] : []),
        ];
    }

    /** @return array<string, mixed> */
    private function showConsultation(string $id): array
    {
        $c = $this->consultation($id);
        $v = $this->consultations->get($c->id);

        return array_filter([
            'id' => $c->id, 'assunto' => $c->subject, 'clientes' => array_map(static fn (array $x) => ['id' => $x['id'], 'nome' => $x['name']], $v['clients']),
            'processo' => $v['matter'] !== null ? ['id' => $v['matter']['id'], 'titulo' => $v['matter']['title']] : null, 'responsavel' => $v['responsibleName'],
            'situacao' => $c->status === 'CLOSED' ? 'encerrado' : 'ativo', 'aguardando' => $c->waitingOn !== null ? self::WAITING_NAMES[$c->waitingOn] : null,
            'etiquetas' => array_column($v['tags'], 'name') ?: null, 'totalDeRegistros' => count($v['notes']),
            'registros' => array_map(static fn (array $n) => ['em' => self::when($n['occurredAt']), 'por' => $n['authorName'], 'texto' => mb_substr(trim(PublicationRules::stripHtml((string) $n['contentHtml'])), 0, self::NOTE_CHARS)], array_slice($v['notes'], 0, self::NOTES)),
        ], static fn ($x) => $x !== null);
    }

    // ================================================================ alterações

    /**
     * Confere o pedido e monta o cartão de confirmação, sem gravar nada.
     *
     * @param  array<string, mixed>  $in
     * @return array<string, mixed>
     */
    public function prepare(string $name, array $in): array
    {
        try {
            return match ($name) {
                'editar_partes' => $this->prepareParty($in),
                'etiquetar' => $this->prepareTags($in),
                'comentar' => $this->prepareComment($in),
                'criar_atendimento' => $this->prepareConsultation($in),
                'editar_atendimento' => $this->prepareConsultationEdit($in),
                'excluir_atendimento' => $this->prepareConsultationRemoval($in),
                'tratar_publicacao' => $this->preparePublication($in),
                'editar_documento' => $this->prepareDocument($in),
                'excluir_documento' => $this->prepareDocumentRemoval($in),
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    /**
     * Grava o que a pessoa confirmou.
     *
     * @param  array<string, mixed>  $input  o `input` de `prepare`
     * @return array<string, mixed>
     */
    public function apply(string $name, array $input): array
    {
        try {
            return match ($name) {
                'editar_partes' => $this->applyParty($input),
                'etiquetar' => $this->applyTags($input),
                'comentar' => $this->applyComment($input),
                'criar_atendimento' => $this->applyConsultation($input),
                'editar_atendimento' => $this->applyConsultationEdit($input),
                'excluir_atendimento' => $this->applyConsultationRemoval($input),
                'tratar_publicacao' => $this->applyPublication($input),
                'editar_documento' => $this->applyDocument($input),
                'excluir_documento' => $this->applyDocumentRemoval($input),
                default => ['erro' => 'Ferramenta desconhecida.'],
            };
        } catch (Throwable $e) {
            return ['erro' => self::failure($e)];
        }
    }

    // ---------------------------------------------------------------- partes do processo

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareParty(array $in): array
    {
        $m = self::matterFor(self::str($in, 'id'));
        if (! ($this->matters->permissions($m)['canEdit'] ?? false)) {
            return ['erro' => 'Esta pessoa não pode editar este processo.'];
        }
        $rows = MatterParty::query()->where('matterId', $m->id)->with('contact:id,name')->orderBy('id')->get();
        $wanted = self::str($in, 'contatoId') !== '' ? self::str($in, 'contatoId') : self::str($in, 'nome');
        if ($wanted === '') {
            return ['erro' => 'Informe a pessoa: contatoId ou nome.'];
        }
        $found = $rows->filter(static fn (MatterParty $p) => $p->contactId === $wanted || self::fold((string) $p->contact?->name) === self::fold($wanted))->values();
        $action = self::str($in, 'acao');
        if ($action === 'adicionar') {
            return $this->addParty($m, $in, $found->isNotEmpty());
        }
        if (! in_array($action, ['alterar', 'remover'], true)) {
            return ['erro' => 'Informe em acao: adicionar, alterar ou remover.'];
        }
        if ($found->count() !== 1) {
            return ['erro' => $found->isEmpty()
                ? 'Esta pessoa não é parte do processo. Partes: '.($rows->map(static fn (MatterParty $p) => $p->contact?->name)->filter()->implode(', ') ?: 'nenhuma').'.'
                : 'A pessoa está mais de uma vez no processo: mude pela tela do processo.'];
        }
        $party = $found[0];
        $name = (string) ($party->contact->name ?? 'Parte');
        $role = Js::truthy($party->roleId) ? (string) StakeholderRole::query()->where('id', $party->roleId)->value('name') : '';
        $lastClient = $party->isClient && $rows->where('isClient', true)->count() <= 1;
        if ($action === 'remover') {
            if ($lastClient) {
                return ['erro' => 'O processo precisa ter ao menos um cliente. Marque outro cliente antes de tirar este.'];
            }

            return [
                'card' => ['title' => 'Tirar pessoa do processo', 'item' => $m->title, 'changes' => self::rows([['Pessoa', null, $name], ['Qualificação', null, $role], ['Cliente', null, self::yes($party->isClient)]]), 'warning' => 'O contato continua cadastrado.'],
                'input' => ['id' => $m->id, 'action' => 'remove', 'partyId' => $party->id, 'contactId' => $party->contactId],
            ];
        }
        $next = [
            'contactId' => $party->contactId, 'roleId' => $party->roleId, 'pole' => $party->pole, 'isClient' => $party->isClient, 'isMainClient' => $party->isMainClient,
        ];
        $changes = [];
        $wantedRole = mb_substr(self::str($in, 'qualificacao'), 0, 100);
        if ($wantedRole !== '' && self::fold($wantedRole) !== self::fold($role)) {
            // O polo segue a qualificação nova, a não ser que a pessoa diga outro.
            $next = ['roleId' => null, 'roleName' => $wantedRole, 'pole' => null] + $next;
            $changes[] = ['Qualificação', $role ?: null, $wantedRole];
        }
        $pole = self::POLES[self::str($in, 'polo')] ?? null;
        if ($pole !== null && $pole !== $party->pole) {
            $next['pole'] = $pole;
            $changes[] = ['Polo', self::POLE_NAMES[$party->pole] ?? null, self::POLE_NAMES[$pole]];
        }
        if (is_bool($in['cliente'] ?? null) && $in['cliente'] !== $party->isClient) {
            if ($lastClient) {
                return ['erro' => 'O processo precisa ter ao menos um cliente. Marque outro antes de desmarcar este.'];
            }
            $next['isClient'] = $in['cliente'];
            $next['isMainClient'] = $next['isClient'] && $next['isMainClient'];
            $changes[] = ['Cliente', self::yes($party->isClient), self::yes($in['cliente'])];
        }
        if (($in['clientePrincipal'] ?? null) === true && ! $party->isMainClient) {
            if (! $next['isClient']) {
                return ['erro' => 'Só um cliente do processo pode ser o principal: mande também cliente=true.'];
            }
            $next['isMainClient'] = true;
            $changes[] = ['Cliente principal', 'Não', 'Sim'];
        }
        if ($changes === []) {
            return ['erro' => 'Nada a mudar: o que foi pedido já está assim no processo.'];
        }
        if ($next['isClient'] && $role === '' && $wantedRole === '') {
            return ['erro' => 'Informe a qualificação do cliente (ex.: Autor, Réu, Reclamante).'];
        }

        return [
            'card' => ['title' => 'Alterar parte do processo', 'item' => $m->title, 'changes' => self::rows([['Pessoa', null, $name], ...$changes])],
            'input' => ['id' => $m->id, 'action' => 'update', 'partyId' => $party->id, 'contactId' => $party->contactId, 'party' => $next],
        ];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function addParty(Matter $m, array $in, bool $already): array
    {
        if (self::str($in, 'contatoId') !== '') {
            $contact = self::contactFor(self::str($in, 'contatoId'));
        } else {
            $same = Contact::query()->whereNull('deletedAt')->whereRaw('f_unaccent(lower("name")) = f_unaccent(lower(?))', [self::str($in, 'nome')])->limit(2)->get(['id', 'name']);
            if ($same->count() > 1) {
                return ['erro' => 'Há mais de um contato com este nome: use buscar_contatos e mande o contatoId.'];
            }
            $contact = $same->first();
        }
        $name = (string) ($contact->name ?? mb_substr(self::str($in, 'nome'), 0, 200));
        if ($already) {
            return ['erro' => $name.' já é parte deste processo. Para mudar a qualificação ou a marca de cliente, use acao "alterar".'];
        }
        $role = mb_substr(self::str($in, 'qualificacao'), 0, 100);
        $main = ($in['clientePrincipal'] ?? false) === true;
        $client = $main || ($in['cliente'] ?? false) === true;
        if ($client && $role === '') {
            return ['erro' => 'Informe a qualificação do cliente (ex.: Autor, Réu, Reclamante).'];
        }
        $pole = self::POLES[self::str($in, 'polo')] ?? null;
        $party = ($contact !== null ? ['contactId' => $contact->id] : ['contactName' => $name]) + ['roleName' => $role !== '' ? $role : null, 'pole' => $pole, 'isClient' => $client, 'isMainClient' => $main];

        return [
            'card' => [
                'title' => 'Vincular contato ao processo', 'item' => $m->title,
                'changes' => self::rows([
                    ['Pessoa', null, $name.($contact === null ? ' (contato novo)' : '')], ['Qualificação', null, $role], ['Polo', null, self::POLE_NAMES[$pole] ?? null],
                    ['Cliente', null, $main ? 'Sim, o principal' : self::yes($client)],
                ]),
            ],
            'input' => ['id' => $m->id, 'action' => 'add', 'contactId' => $contact?->id, 'party' => $party],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyParty(array $input): array
    {
        $m = self::matterFor((string) ($input['id'] ?? ''));
        $party = isset($input['party']) ? Controller::validated(MatterSchemas::matterPartyUpsert(), (array) $input['party']) : [];
        $partyId = (string) ($input['partyId'] ?? '');
        $current = MatterParty::query()->where('matterId', $m->id)->where($partyId !== '' ? 'id' : 'contactId', $partyId !== '' ? $partyId : ($input['contactId'] ?? null))->first();
        if ($partyId !== '' && $current?->contactId !== ($input['contactId'] ?? null)) {
            throw self::no('As partes do processo mudaram depois do pedido. Consulte de novo e peça a alteração outra vez.');
        }
        if ($partyId === '' && ! empty($input['contactId']) && $current !== null) {
            throw self::no('Esta pessoa já é parte do processo.');
        }
        match ($input['action'] ?? '') {
            'add' => $this->matters->addParty($m->id, $party),
            'update' => $this->matters->updateParty($m->id, $partyId, $party),
            'remove' => $this->matters->removeParty($m->id, $partyId),
            default => throw self::no('Alteração desconhecida.'),
        };

        return ['ok' => ['add' => 'Contato vinculado ao processo.', 'update' => 'Parte alterada.', 'remove' => 'Pessoa tirada do processo.'][$input['action']], 'id' => $m->id, 'titulo' => $m->title, 'link' => '/app/matters/'.$m->id];
    }

    // ---------------------------------------------------------------- etiquetas e comentários

    /** O registro pedido, visível e fora do segredo. @return array{0: string, 1: Contact|Matter|Consultation, 2: string, 3: string} tipo, registro, nome e link */
    private function record(string $type, string $id): array
    {
        [$entity, $page] = self::ENTITIES[$type] ?? throw self::no('Informe o tipo: contato, processo ou atendimento.');
        $row = match ($entity) {
            'CONTACT' => self::contactFor($id),
            'MATTER' => self::matterFor($id),
            default => $this->consultation($id),
        };

        return [$entity, $row, (string) ($row instanceof Contact ? $row->name : ($row instanceof Matter ? $row->title : $row->subject)), $page.$row->id];
    }

    /** @return array<string, string> id => nome */
    private static function allTags(): array
    {
        return Tag::query()->orderByRaw('lower(name)')->pluck('name', 'id')->map(static fn ($n) => (string) $n)->all();
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareTags(array $in): array
    {
        [$entity, $row, $name] = $this->record(self::str($in, 'tipo'), self::str($in, 'id'));
        $all = self::allTags();
        $add = self::tagIds(self::strings($in, 'adicionar'), $all, 'A etiqueta');
        $remove = self::tagIds(self::strings($in, 'remover'), $all, 'A etiqueta');
        $before = $row->tagIds ?? [];
        $after = self::mergeTags($before, $add, $remove);
        if ($after === $before) {
            return ['erro' => 'Nada a mudar: as etiquetas já estão assim.'];
        }
        Controller::validated(TagSchemas::assign(), ['entity' => $entity, 'id' => $row->id, 'tagIds' => $after]);
        $names = static fn (array $ids) => implode(', ', array_intersect_key($all, array_fill_keys($ids, true)));

        return [
            'card' => ['title' => 'Mudar etiquetas', 'item' => $name, 'changes' => self::rows([['Etiquetas', $names($before) ?: null, $names($after) ?: 'Nenhuma']])],
            'input' => ['type' => self::str($in, 'tipo'), 'id' => $row->id, 'add' => $add, 'remove' => $remove],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyTags(array $input): array
    {
        [$entity, $row, $name, $link] = $this->record((string) ($input['type'] ?? ''), (string) ($input['id'] ?? ''));
        $b = Controller::validated(TagSchemas::assign(), ['entity' => $entity, 'id' => $row->id, 'tagIds' => self::mergeTags($row->tagIds ?? [], (array) $input['add'], (array) $input['remove'])]);
        $this->tags->assign($b['entity'], $b['id'], $b['tagIds']);

        return ['ok' => 'Etiquetas alteradas.', 'id' => $row->id, 'titulo' => $name, 'link' => $link];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareComment(array $in): array
    {
        [$entity, $row, $name] = $this->record(self::str($in, 'tipo'), self::str($in, 'id'));
        $mentions = array_map(fn (string $who) => $this->person($who), self::strings($in, 'mencionar'));
        $b = Controller::validated(CommentSchemas::comment(), ['entity' => $entity, 'id' => $row->id, 'text' => self::str($in, 'texto'), 'mentions' => array_column($mentions, 'id')]);

        return [
            'card' => ['title' => 'Comentar', 'item' => $name, 'changes' => self::rows([['Comentário', null, $b['text']], ['Avisar', null, implode(', ', array_column($mentions, 'name'))]])],
            'input' => ['type' => self::str($in, 'tipo'), 'id' => $row->id, 'text' => $b['text'], 'mentions' => $b['mentions']],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyComment(array $input): array
    {
        [$entity, $row, $name, $link] = $this->record((string) ($input['type'] ?? ''), (string) ($input['id'] ?? ''));
        $this->comments->create(Controller::validated(CommentSchemas::comment(), ['entity' => $entity, 'id' => $row->id, 'text' => $input['text'] ?? '', 'mentions' => $input['mentions'] ?? []]));

        return ['ok' => 'Comentário publicado.', 'id' => $row->id, 'titulo' => $name, 'link' => $link];
    }

    // ---------------------------------------------------------------- atendimentos

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareConsultation(array $in): array
    {
        $clients = array_map(self::contactFor(...), self::strings($in, 'clienteIds'));
        $matter = self::str($in, 'processoId') !== '' ? self::matterFor(self::str($in, 'processoId')) : null;
        $who = self::str($in, 'responsavel') !== '' ? $this->person(self::str($in, 'responsavel')) : null;
        $input = Controller::validated(ConsultationSchemas::create(), [
            'clientIds' => array_map(static fn (Contact $c) => $c->id, $clients), 'subject' => self::str($in, 'assunto'), 'matterId' => $matter?->id, 'responsibleId' => $who['id'] ?? null, 'noteHtml' => self::html(self::str($in, 'registro')),
        ]);

        return [
            'card' => [
                'title' => 'Abrir atendimento', 'item' => $input['subject'],
                'changes' => self::rows([
                    ['Clientes', null, implode(', ', array_map(static fn (Contact $c) => $c->name, $clients))], ['Processo', null, $matter?->title], ['Responsável', null, $who['name'] ?? 'Você'], ['Registro', null, self::str($in, 'registro')],
                ]),
                'warning' => array_filter($clients, static fn (Contact $c) => ! $c->isClient) !== [] ? 'Quem ainda não é cliente passa a ser.' : null,
            ],
            'input' => $input,
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyConsultation(array $input): array
    {
        $b = Controller::validated(ConsultationSchemas::create(), $input);
        if (Js::truthy($b['matterId'])) {
            self::matterFor((string) $b['matterId']);
        }
        $c = $this->consultations->create($b);

        return ['ok' => 'Atendimento aberto.', 'id' => $c['id'], 'titulo' => $c['subject'], 'link' => '/app/consultations/'.$c['id']];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareConsultationEdit(array $in): array
    {
        $c = $this->consultation(self::str($in, 'id'));
        $patch = [];
        $rows = [];
        if (self::str($in, 'assunto') !== '' && self::str($in, 'assunto') !== $c->subject) {
            $patch['subject'] = self::str($in, 'assunto');
            $rows[] = ['Assunto', $c->subject, $patch['subject']];
        }
        $before = $c->clientIds ?? [];
        $clients = self::mergeTags($before, array_map(static fn (string $id) => self::contactFor($id)->id, self::strings($in, 'adicionarClientes')), self::strings($in, 'removerClientes'));
        if ($clients !== $before) {
            $names = Contact::query()->whereIn('id', [...$before, ...$clients])->pluck('name', 'id')->all();
            $list = static fn (array $ids) => implode(', ', array_map(static fn (string $id) => $names[$id] ?? '—', $ids));
            $patch['clientIds'] = $clients;
            $rows[] = ['Clientes', $list($before) ?: null, $list($clients)];
        }
        if (self::str($in, 'processoId') !== '') {
            $matter = self::none(self::str($in, 'processoId')) ? null : self::matterFor(self::str($in, 'processoId'));
            if ($matter?->id !== $c->matterId) {
                $patch['matterId'] = $matter?->id;
                $rows[] = ['Processo', self::matterName($c->matterId), $matter->title ?? 'Nenhum'];
            }
        }
        if (self::str($in, 'responsavel') !== '') {
            $who = $this->person(self::str($in, 'responsavel'));
            if ($who['id'] !== $c->responsibleId) {
                $patch['responsibleId'] = $who['id'];
                $rows[] = ['Responsável', $this->people->label($c->responsibleId, null), $who['name']];
            }
        }
        $status = ['ativo' => 'ACTIVE', 'encerrado' => 'CLOSED'][self::str($in, 'situacao')] ?? null;
        $status = $status !== $c->status ? $status : null;
        if ($status !== null) {
            $rows[] = ['Situação', $c->status === 'CLOSED' ? 'Encerrado' : 'Ativo', $status === 'CLOSED' ? 'Encerrado' : 'Ativo'];
        }
        $waits = array_key_exists(self::str($in, 'aguardando'), self::WAITING);
        $waiting = $waits ? self::WAITING[self::str($in, 'aguardando')] : null;
        if ($waits && ($status ?? $c->status) === 'CLOSED') {
            return ['erro' => 'O atendimento encerrado não aguarda ninguém: reabra para marcar de quem é a vez.'];
        }
        $waits = $waits && $waiting !== $c->waitingOn;
        if ($waits) {
            $rows[] = ['Aguardando', self::WAITING_NAMES[$c->waitingOn ?? ''], self::WAITING_NAMES[$waiting ?? '']];
        }
        if (($patch !== [] || $status !== null) && ! Permissions::canEditRecord(Ctx::member(), $c)) {
            return ['erro' => 'Esta pessoa não pode editar este atendimento; só acrescentar registros e marcar de quem é a vez.'];
        }
        if ($patch !== []) {
            Controller::validated(ConsultationSchemas::update(), $patch + self::consultationBody($c));
        }
        $note = self::str($in, 'registrar');
        $rows[] = ['Registro novo', null, $note];
        if (self::rows($rows) === []) {
            return ['erro' => 'Nada a mudar: o que foi pedido já está assim no atendimento.'];
        }

        return [
            'card' => ['title' => 'Alterar atendimento', 'item' => $c->subject, 'changes' => self::rows($rows)],
            'input' => [
                'id' => $c->id, 'patch' => $patch, 'status' => $status, 'waits' => $waits, 'waiting' => $waiting, 'note' => $note,
                'visto' => self::seen($c, [...array_keys($patch), ...($status !== null ? ['status'] : []), ...($waits ? ['waitingOn'] : [])]),
            ],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyConsultationEdit(array $input): array
    {
        $c = $this->consultation((string) ($input['id'] ?? ''));
        $patch = (array) ($input['patch'] ?? []);
        $seen = (array) ($input['visto'] ?? []);
        if (isset($patch['clientIds']) && array_key_exists('clientIds', $seen)) {
            // Só entra quem o cartão pôs e só sai quem ele tirou: a lista pode ter mudado enquanto a pessoa decidia.
            [$before, $after] = [(array) $seen['clientIds'], (array) $patch['clientIds']];
            $patch['clientIds'] = self::mergeTags($c->clientIds ?? [], array_values(array_diff($after, $before)), array_values(array_diff($before, $after)));
            unset($seen['clientIds']);
        }
        self::requireUnchanged('O atendimento', $c, $seen);
        if (Js::truthy($patch['matterId'] ?? null)) {
            self::matterFor((string) $patch['matterId']);
        }
        $steps = [];
        if ($patch !== []) {
            // A edição substitui o cadastro inteiro: vai o atual com o que mudou.
            $steps['os dados'] = fn () => $this->consultations->update($c->id, Controller::validated(ConsultationSchemas::update(), $patch + self::consultationBody($c)));
        }
        if (Js::truthy($input['note'] ?? null)) {
            $steps['o registro novo'] = fn () => $this->consultations->addNote($c->id, Controller::validated(ConsultationSchemas::note(), ['contentHtml' => self::html((string) $input['note'])]));
        }
        if (Js::truthy($input['status'] ?? null)) {
            $steps['a situação'] = fn () => $this->consultations->setStatus($c->id, (string) $input['status']);
        }
        if (($input['waits'] ?? false) === true) {
            $steps['de quem é a vez'] = fn () => $this->consultations->setWaiting($c->id, Controller::validated(ConsultationSchemas::waiting(), ['waitingOn' => $input['waiting'] ?? null])['waitingOn']);
        }

        return self::run($steps, 'Atendimento alterado.') + ['id' => $c->id, 'titulo' => (string) ($patch['subject'] ?? $c->subject), 'link' => '/app/consultations/'.$c->id];
    }

    /** @return array<string, mixed> */
    private static function consultationBody(Consultation $c): array
    {
        return ['clientIds' => $c->clientIds ?? [], 'subject' => $c->subject, 'matterId' => $c->matterId, 'responsibleId' => $c->responsibleId];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareConsultationRemoval(array $in): array
    {
        $c = $this->consultation(self::str($in, 'id'));
        if (! Permissions::canDeleteRecord(Ctx::member(), $c)) {
            return ['erro' => 'Esta pessoa não pode excluir este atendimento.'];
        }

        return [
            'card' => [
                'title' => 'Excluir atendimento', 'item' => $c->subject, 'danger' => true, 'warning' => 'Vai para a lixeira, onde fica por 30 dias.',
                'changes' => self::rows([['Processo', null, self::matterName($c->matterId)], ['Registros', null, (string) ConsultationNote::query()->where('consultationId', $c->id)->count()]]),
            ],
            'input' => ['id' => $c->id],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyConsultationRemoval(array $input): array
    {
        $c = $this->consultation((string) ($input['id'] ?? ''));
        $this->consultations->remove($c->id);

        return ['ok' => 'Atendimento excluído.', 'titulo' => $c->subject];
    }

    private function consultation(string $id): Consultation
    {
        $c = $id !== '' ? Consultation::query()->whereNull('deletedAt')->where(ActivityUtils::visibleConsultationWhere(Ctx::member()))->find($id) : null;
        if ($c === null) {
            throw self::no('Atendimento não encontrado: busque com buscar_atendimentos.');
        }
        if (OfficeSecrecy::covers($c)) {
            throw new AppError(422, 'CAPTAIN_SECRECY', OfficeContext::SECRECY);
        }

        return $c;
    }

    // ---------------------------------------------------------------- publicações

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function preparePublication(array $in): array
    {
        $p = $this->publication(self::str($in, 'id'));
        $action = self::str($in, 'acao');
        [$title, $after] = self::PUBLICATION[$action] ?? throw self::no('Informe em acao: vincular, concluir, dispensar, restaurar ou excluir.');
        if ($p->status === 'ASSIGNED') {
            return ['erro' => 'Esta publicação já foi concluída e não muda mais.'];
        }
        if (($action === 'restaurar') !== ($p->status === 'REJECTED') && in_array($action, ['restaurar', 'dispensar'], true)) {
            return ['erro' => $action === 'restaurar' ? 'Só a publicação dispensada pode ser restaurada.' : 'Esta publicação já foi dispensada.'];
        }
        $matter = in_array($action, ['vincular', 'concluir'], true) && self::str($in, 'processoId') !== '' ? self::matterFor(self::str($in, 'processoId')) : null;
        if ($action === 'vincular' && $matter === null) {
            return ['erro' => 'Informe o processoId.'];
        }
        if ($action === 'vincular' && $matter->id === $p->matterId) {
            return ['erro' => 'A publicação já está vinculada a este processo.'];
        }
        $current = self::matterName($p->matterId);

        return [
            'card' => [
                'title' => $title, 'item' => self::publicationName($p), 'danger' => $action === 'excluir',
                'changes' => self::rows([
                    ['Processo', $matter !== null && $matter->id !== $p->matterId ? $current : null, $matter->title ?? $current],
                    ['Situação', $after !== null ? (self::PUBLICATION_STATUS[$p->status] ?? 'Recebida') : null, $after],
                    ['Atividades abertas dela', null, $action === 'excluir' && ($in['cancelarAtividades'] ?? false) === true ? 'Canceladas' : null],
                ]),
                'warning' => match ($action) {
                    'excluir' => 'O texto da publicação é apagado e ela não volta. Use só quando ela não for do escritório.',
                    'vincular' => 'A publicação entra nos andamentos do processo e continua por tratar.',
                    default => null,
                },
            ],
            'input' => ['id' => $p->id, 'action' => $action, 'matterId' => $matter?->id, 'cancel' => ($in['cancelarAtividades'] ?? false) === true ? true : null],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyPublication(array $input): array
    {
        $p = $this->publication((string) ($input['id'] ?? ''));
        $name = self::publicationName($p);
        $matterId = Js::truthy($input['matterId'] ?? null) ? self::matterFor((string) $input['matterId'])->id : null;
        match ($input['action'] ?? '') {
            'vincular' => $this->publications->link($p->id, ['matterId' => (string) $matterId]),
            'concluir' => $matterId !== null
                ? $this->publications->assign($p->id, Controller::validated(PublicationSchemas::publicationAssign(), ['matterId' => $matterId, 'createActivities' => []]))
                : $this->publications->complete($p->id),
            'dispensar' => $this->publications->discard($p->id),
            'restaurar' => $this->publications->restore($p->id),
            'excluir' => $this->publications->exclude($p->id, ['cancelActivities' => $input['cancel'] ?? null]),
            default => throw self::no('Ação desconhecida.'),
        };
        if ($input['action'] === 'excluir') {
            return ['ok' => 'Publicação excluída.', 'titulo' => $name];
        }

        return ['ok' => ['vincular' => 'Publicação vinculada ao processo.', 'concluir' => 'Publicação concluída.', 'dispensar' => 'Publicação dispensada.', 'restaurar' => 'Publicação restaurada.'][$input['action']], 'id' => $p->id, 'titulo' => $name, 'link' => '/app/publications/'.$p->id];
    }

    private function publication(string $id): Publication
    {
        if (! self::publicationsOn()) {
            throw self::no('Esta pessoa não tem acesso às publicações.');
        }
        $p = $id !== '' ? Publication::query()->where('status', '!=', 'EXCLUDED')->find($id) : null;
        if ($p === null) {
            throw self::no('Publicação não encontrada.');
        }
        if (OfficeSecrecy::covers($p)) {
            throw new AppError(422, 'CAPTAIN_SECRECY', OfficeContext::SECRECY);
        }

        return $p;
    }

    private static function publicationName(Publication $p): string
    {
        return 'Publicação de '.OfficeContext::date($p->publishedAt).(Js::truthy($p->cnjNumber) ? ' · '.Validators::formatCnj((string) $p->cnjNumber) : '');
    }

    // ---------------------------------------------------------------- documentos

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareDocument(array $in): array
    {
        $d = $this->document(self::str($in, 'id'));
        $patch = [];
        $rows = [];
        $title = self::str($in, 'titulo');
        if ($title !== '' && $title !== $d->description) {
            $patch['description'] = $title;
            $rows[] = ['Título', $d->description, $title];
        }
        $links = [
            'processoId' => ['matterId', 'Processo', static fn (string $id) => [($m = self::matterFor($id))->id, $m->title], self::matterName($d->matterId)],
            'contatoId' => ['contactId', 'Contato', static fn (string $id) => [($c = self::contactFor($id))->id, $c->name], self::contactName($d->contactId)],
            'atendimentoId' => ['consultationId', 'Atendimento', fn (string $id) => [($c = $this->consultation($id))->id, $c->subject], Js::truthy($d->consultationId) ? (string) Consultation::query()->where('id', $d->consultationId)->value('subject') : null],
        ];
        foreach ($links as $arg => [$field, $label, $find, $before]) {
            if (self::str($in, $arg) === '') {
                continue;
            }
            [$id, $name] = self::none(self::str($in, $arg)) ? [null, 'Nenhum'] : $find(self::str($in, $arg));
            if ($id !== $d->{$field}) {
                $patch[$field] = $id;
                $rows[] = [$label, $before, $name];
            }
        }
        if (self::str($in, 'responsavel') !== '') {
            $who = $this->person(self::str($in, 'responsavel'));
            if ($who['id'] !== $d->responsibleId) {
                $patch['responsibleId'] = $who['id'];
                $rows[] = ['Responsável', $this->people->label($d->responsibleId, null), $who['name']];
            }
        }
        $share = $in['compartilharComCliente'] ?? null;
        if (is_bool($share) && $share !== (bool) $d->shareWithClient) {
            $patch['shareWithClient'] = $share;
            $rows[] = ['Compartilhado com o cliente', self::yes((bool) $d->shareWithClient), self::yes($share)];
        }
        if ($patch === []) {
            return ['erro' => 'Nada a mudar: o que foi pedido já está assim no documento.'];
        }

        return [
            'card' => ['title' => 'Alterar documento', 'item' => $d->description, 'changes' => self::rows($rows), 'warning' => $share === true && isset($patch['shareWithClient']) ? 'O cliente passa a ver o documento no portal.' : null],
            'input' => ['id' => $d->id, 'patch' => Controller::validated(DocumentSchemas::documentUpdate(), $patch), 'visto' => self::seen($d, array_keys($patch))],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyDocument(array $input): array
    {
        $d = $this->document((string) ($input['id'] ?? ''));
        self::requireUnchanged('O documento', $d, (array) ($input['visto'] ?? []));
        $patch = (array) ($input['patch'] ?? []);
        if (Js::truthy($patch['matterId'] ?? null)) {
            self::matterFor((string) $patch['matterId']);
        }
        if (Js::truthy($patch['consultationId'] ?? null)) {
            $this->consultation((string) $patch['consultationId']);
        }
        $out = $this->documents->update($d->id, Controller::validated(DocumentSchemas::documentUpdate(), $patch));

        return ['ok' => 'Documento alterado.', 'id' => $d->id, 'titulo' => $out['description'], 'link' => '/app/documents/'.$d->id.'/edit'];
    }

    /** @param array<string, mixed> $in @return array<string, mixed> */
    private function prepareDocumentRemoval(array $in): array
    {
        $d = $this->document(self::str($in, 'id'));

        return [
            'card' => [
                'title' => 'Excluir documento', 'item' => $d->description, 'danger' => true, 'warning' => 'Vai para a lixeira, onde fica por 30 dias.',
                'changes' => self::rows([['Arquivo', null, $d->fileName], ['Processo', null, self::matterName($d->matterId)], ['Contato', null, self::contactName($d->contactId)]]),
            ],
            'input' => ['id' => $d->id],
        ];
    }

    /** @param array<string, mixed> $input @return array<string, mixed> */
    private function applyDocumentRemoval(array $input): array
    {
        $d = $this->document((string) ($input['id'] ?? ''));
        $this->documents->remove($d->id);

        return ['ok' => 'Documento excluído.', 'titulo' => $d->description];
    }

    /** Documento que a pessoa pode alterar, fora do segredo de justiça. */
    private function document(string $id): Document
    {
        $m = Ctx::member();
        $d = $id !== '' ? Document::query()->whereNull('deletedAt')->where(ActivityUtils::visibleDocumentWhere($m))->find($id) : null;
        if ($d === null) {
            throw self::no('Documento não encontrado: busque com buscar_documentos.');
        }
        if (OfficeSecrecy::covers($d)) {
            throw new AppError(422, 'CAPTAIN_SECRECY', OfficeContext::SECRECY);
        }
        if ($d->createdById !== $m->userId && $d->responsibleId !== $m->userId && ! Permissions::can($m, 'records.editOthers')) {
            throw self::no('Esta pessoa não pode alterar este documento.');
        }

        return $d;
    }

    // ---------------------------------------------------------------- apoio

    /** Uma pessoa do escritório: aqui, a equipe não serve de responsável. @return array{id: string, name: string} */
    private function person(string $name): array
    {
        $who = $this->people->resolve($name);
        if ($who['kind'] !== 'USER') {
            throw self::no('Aqui vai uma pessoa, e não uma equipe: '.$who['name'].'.');
        }

        return ['id' => $who['id'], 'name' => $who['name']];
    }

    /** O texto do pedido nos parágrafos do registro. */
    private static function html(string $text): string
    {
        $parts = array_filter(array_map('trim', preg_split('/\n{2,}/', str_replace("\r", '', $text)) ?: []), static fn (string $p) => $p !== '');

        return implode('', array_map(static fn (string $p) => '<p>'.str_replace("\n", '<br>', htmlspecialchars($p, ENT_QUOTES)).'</p>', $parts));
    }
}
