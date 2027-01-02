import { Button } from '@orvya/ui';

/** O fim de uma lista em páginas. Se a próxima não veio, diz isso, e o botão busca de novo. */
export function MoreButton({
  list,
}: {
  list: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => Promise<unknown>;
  };
}) {
  if (!list.hasNextPage) return null;
  return (
    <div className="flex flex-col items-center gap-1 py-2">
      {list.isFetchNextPageError && !list.isFetchingNextPage && (
        <p role="alert" className="m-0 text-xs text-destructive">
          Não foi possível carregar mais.
        </p>
      )}
      <Button
        size="sm"
        variant="ghost"
        loading={list.isFetchingNextPage}
        onClick={() => void list.fetchNextPage()}
      >
        Carregar mais
      </Button>
    </div>
  );
}
