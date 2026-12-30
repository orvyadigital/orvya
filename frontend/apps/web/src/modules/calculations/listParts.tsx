import { useEffect, useRef, useState } from 'react';
import { FilterButton, FilterChips, Icon, SearchField, Sub, type Column, type FilterGroup } from '@orvya/ui';
import { titleCell } from '@/modules/matters/styles';
import { useUrlFilters } from '@/modules/views/useUrlFilters';

// Peças comuns à lista de atualização judicial e a "Meus cálculos".

/** Busca e filtro (`filterKey`) na URL, com os vínculos do endereço (`?matterId=` ou `?contactId=`). */
export function useCalculationFilters(filterKey: string) {
  const { get, set } = useUrlFilters();
  const filter = get(filterKey);
  const appliedQ = get('q');
  const [q, setQ] = useState(appliedQ);
  const queryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(queryTimer.current);
    setQ(appliedQ);
  }, [appliedQ]);
  useEffect(() => () => clearTimeout(queryTimer.current), []);
  const updateQ = (text: string) => {
    setQ(text);
    clearTimeout(queryTimer.current);
    queryTimer.current = setTimeout(() => set({ q: text.trim() }), 350);
  };
  const links = { matterId: get('matterId') || null, contactId: get('contactId') || null };
  return {
    filterKey,
    filter,
    setFilter: (value: string) => set({ [filterKey]: value }),
    appliedQ,
    q,
    updateQ,
    links,
    filtering: !!appliedQ || !!filter || !!links.matterId || !!links.contactId,
  };
}

/** Pesquisa, filtro e o contador acima da tabela. */
export function CalculationsSearch({
  filters,
  groups,
  total,
  grandTotal,
}: {
  filters: ReturnType<typeof useCalculationFilters>;
  groups: FilterGroup[];
  total: number;
  grandTotal: number;
}) {
  const { filterKey, filter, setFilter, q, updateQ, filtering } = filters;
  const value = { [filterKey]: filter };
  return (
    <>
      <SearchField
        inputLabel="Pesquisar cálculos"
        value={q}
        onClear={() => updateQ('')}
        onChange={updateQ}
        filters={
          <FilterButton
            title="Filtros dos cálculos"
            groups={groups}
            value={value}
            onApply={(next) => setFilter(next[filterKey] ?? '')}
          />
        }
      />
      <FilterChips className="mt-2" groups={groups} value={value} onRemove={() => setFilter('')} />
      {/* Contador só com busca/filtro ativo; o espaçamento acima da tabela se mantém. */}
      <div
        className={
          filtering ? 'mt-5 mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground' : 'mt-5'
        }
      >
        {filtering && (
          <>
            <Icon name="list-ul" size="sm" aria-hidden />
            <span>
              {total} de {grandTotal} cálculos
            </span>
          </>
        )}
      </div>
    </>
  );
}

/** Descrição do cálculo, com o processo e a pessoa vinculados abaixo. */
export const descriptionColumn: Column<{
  description: string;
  matter: { title: string } | null;
  contact: { name: string } | null;
}> = {
  key: 'description',
  header: 'Descrição',
  render: (r) => (
    <span className={titleCell}>
      <strong className="list-title">{r.description || 'Cálculo sem descrição'}</strong>
      {(r.matter || r.contact) && <Sub>{[r.matter?.title, r.contact?.name].filter(Boolean).join(' · ')}</Sub>}
    </span>
  ),
};
