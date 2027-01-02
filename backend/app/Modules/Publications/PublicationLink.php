<?php

namespace App\Modules\Publications;

use App\Core\Database\Db;
use Illuminate\Database\Query\Builder;

/** Vínculo automático entre publicações e processos (publication-link.ts). */
final class PublicationLink
{
    /**
     * Vincula as publicações não excluídas sem processo ao processo do escritório com o mesmo número CNJ (só quando há
     * exatamente um, não excluído) e põe cada publicação vinculada nos andamentos do processo dela. Roda na captura, na
     * importação e ao salvar processo com número novo, para alcançar também processos cadastrados depois da publicação.
     * A regra vive na função do banco `publication_link_matters`, a mesma que a captura do DJEN (serviço Node) chama;
     * as que estavam num processo da lixeira são levadas antes, aqui.
     */
    public static function linkPublicationsToMatters(string $tenantId): int
    {
        return Db::adminTx(static function () use ($tenantId): int {
            $taken = self::takeFromTrash($tenantId);

            return $taken + (int) Db::admin()->selectOne('SELECT publication_link_matters(?) AS n', [$tenantId])->n;
        });
    }

    /**
     * Processo excluído e cadastrado de novo: as publicações do que está na lixeira, também as concluídas, passam para o
     * que está em uso com o número delas (só quando há exatamente um). As de processo em segredo de justiça só passam
     * para outro em segredo. Os andamentos acompanham em `publication_sync_movements`, que a função do vínculo chama.
     */
    private static function takeFromTrash(string $tenantId): int
    {
        return (int) Db::admin()->selectOne(<<<'SQL'
            WITH taken AS (
              UPDATE "Publication" p SET "matterId" = m.id
                FROM "Matter" gone, (
                  SELECT "cnjNumber", min(id) AS id, bool_and("judicialSecrecy") AS secret FROM "Matter"
                   WHERE "tenantId" = ? AND "deletedAt" IS NULL AND "cnjNumber" IN (
                     SELECT pb."cnjNumber" FROM "Publication" pb JOIN "Matter" d ON d.id = pb."matterId" AND d."tenantId" = pb."tenantId"
                      WHERE pb."tenantId" = ? AND pb.status <> 'EXCLUDED' AND d."deletedAt" IS NOT NULL
                   )
                   GROUP BY "cnjNumber" HAVING count(*) = 1
                ) m
               WHERE p."tenantId" = ? AND p.status <> 'EXCLUDED' AND p."cnjNumber" = m."cnjNumber"
                 AND gone.id = p."matterId" AND gone."tenantId" = p."tenantId" AND gone."deletedAt" IS NOT NULL
                 AND (NOT gone."judicialSecrecy" OR m.secret)
              RETURNING p."matterId", p."publishedAt"
            ), bump AS (
              UPDATE "Matter" m SET "lastMovementAt" = l.at
                FROM (SELECT "matterId", max("publishedAt") AS at FROM taken GROUP BY "matterId") l
               WHERE m.id = l."matterId" AND m."tenantId" = ? AND (m."lastMovementAt" IS NULL OR m."lastMovementAt" < l.at)
              RETURNING 1
            )
            SELECT count(*) AS n FROM taken
            SQL, [$tenantId, $tenantId, $tenantId, $tenantId])->n;
    }

    /** O andamento de uma publicação: criado no processo dela, ou levado junto quando ela troca de processo. */
    public static function syncMovement(string $tenantId, string $publicationId): void
    {
        $moved = self::movement($tenantId, $publicationId)->first(['matterId', 'occurredAt']);
        Db::app()->select('SELECT publication_sync_movements(?, ?)', [$tenantId, $publicationId]);
        if ($moved) {
            // A função só leva ao processo a data do andamento que ela cria.
            self::refreshLastMovement($tenantId, [$moved->matterId, self::movement($tenantId, $publicationId)->value('matterId')], $moved->occurredAt);
        }
    }

    /** Publicação excluída ("não é do escritório"): o texto é apagado, e o andamento dela também. */
    public static function removeMovement(string $tenantId, string $publicationId): void
    {
        $removed = self::movement($tenantId, $publicationId)->first(['matterId', 'occurredAt']);
        if ($removed) {
            self::movement($tenantId, $publicationId)->delete();
            self::refreshLastMovement($tenantId, [$removed->matterId], $removed->occurredAt);
        }
    }

    private static function movement(string $tenantId, string $publicationId): Builder
    {
        return Db::app()->table('Movement')->where('tenantId', $tenantId)->where('source', 'PUBLICATION')->where('sourceKey', "publication:$publicationId");
    }

    /**
     * Última movimentação dos processos em que um andamento de `$occurredAt` saiu ou entrou. A que já era mais nova fica:
     * pode ser a data informada pelo tribunal, sem andamento gravado.
     *
     * @param  list<string>  $matterIds
     */
    private static function refreshLastMovement(string $tenantId, array $matterIds, string $occurredAt): void
    {
        Db::app()->table('Matter')->where('tenantId', $tenantId)->whereIn('id', $matterIds)
            ->where(static fn (Builder $q) => $q->whereNull('lastMovementAt')->orWhere('lastMovementAt', '<=', $occurredAt))
            ->update(['lastMovementAt' => Db::app()->raw('(SELECT max("occurredAt") FROM "Movement" WHERE "Movement"."matterId" = "Matter".id AND "Movement"."tenantId" = "Matter"."tenantId")')]);
    }
}
