import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BackLink,
  Badge,
  Button,
  Card,
  CodeBlock,
  DescriptionList,
  DragHandle,
  EntityIcon,
  FilterButton,
  FilterPeriod,
  Kpi,
  KpiRow,
  LinkProvider,
  PageHeader,
  PageTitle,
  RowMenu,
  SearchBox,
  Spinner,
  StatusDot,
  Table,
  Tabs,
  type FilterGroup,
} from '@orvya/ui';

/*
 * Componentes únicos do design system (packages/ui) que substituíram as cópias do kit do Super Admin e dos módulos:
 * cada teste cobre o contrato que as telas usam.
 */

afterEach(cleanup);

const GROUPS: FilterGroup[] = [
  {
    key: 'status',
    title: 'Situação',
    allLabel: 'Todas as situações',
    options: [
      { value: 'ACTIVE', label: 'Ativos', count: 12 },
      { value: 'TRIAL', label: 'Em avaliação' },
    ],
  },
  {
    key: 'plan',
    title: 'Plano',
    multiple: true,
    options: [
      { value: 'SMART', label: 'Smart' },
      { value: 'PRO', label: 'Pro' },
    ],
  },
];

function Filters({ onApply = vi.fn() }: { onApply?: (next: Record<string, string>) => void }) {
  const [value, setValue] = useState<Record<string, string>>({ status: '', plan: '' });
  return (
    <FilterButton
      title="Filtros de teste"
      groups={GROUPS}
      value={value}
      onApply={(next) => {
        onApply(next);
        setValue(next);
      }}
    />
  );
}

describe('linha de filtros', () => {
  it('abre a linha no Filtrar e aplica cada escolha na hora, com o valor, o "×" e a contagem', () => {
    const onApply = vi.fn();
    render(<Filters onApply={onApply} />);
    const trigger = screen.getByRole('button', { name: 'Filtrar' });
    const row = document.getElementById(trigger.getAttribute('aria-controls')!)!;
    expect(row.dataset.state).toBe('closed');
    fireEvent.click(trigger);
    expect(row.dataset.state).toBe('open');
    fireEvent.click(screen.getByRole('button', { name: 'Situação' }));
    let panel = screen.getByRole('dialog', { name: 'Situação' });
    // A opção que limpa o grupo e a contagem por opção.
    expect(
      within(panel).getByRole('radio', { name: 'Todas as situações' }).getAttribute('aria-checked'),
    ).toBe('true');
    fireEvent.click(within(panel).getByRole('radio', { name: 'Ativos (12)' }));
    expect(onApply).toHaveBeenLastCalledWith({ status: 'ACTIVE', plan: '' });
    // Sem Cancelar nem Aplicar; o painel segue aberto para trocar a escolha.
    expect(within(panel).queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Situação: Ativos' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Plano' }));
    panel = screen.getByRole('dialog', { name: 'Plano' });
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Smart' }));
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'Pro' }));
    expect(onApply).toHaveBeenLastCalledWith({ status: 'ACTIVE', plan: 'SMART,PRO' });
    expect(screen.getByRole('button', { name: 'Filtros (2)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remover Plano: Smart, Pro' }));
    expect(screen.queryByText('Plano: Smart, Pro')).toBeNull();
    expect(screen.getByRole('button', { name: 'Filtro (1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(onApply).toHaveBeenLastCalledWith({ status: '', plan: '' });
    expect(screen.getByRole('button', { name: 'Filtrar' })).toBeTruthy();
  });

  it('põe os aplicados no começo da linha só depois de fechar o painel', () => {
    render(<Filters />);
    const names = () =>
      Array.from(document.querySelectorAll('[data-filter-item]')).map((item) => item.textContent);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Plano' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pro' }));
    expect(names()).toEqual(['Situação', 'Plano: Pro']);
    fireEvent.click(screen.getByRole('button', { name: 'Plano: Pro' }));
    expect(names()).toEqual(['Plano: Pro', 'Situação']);
  });

  it('já começa aberta com filtro aplicado e mostra os sem campos só enquanto aplicados', () => {
    const onClear = vi.fn();
    const { rerender } = render(
      <FilterButton
        title="Filtros da lista"
        fields={[{ key: 'office', title: 'Escritório', value: 'Silva', onClear }]}
      />,
    );
    expect(screen.getByRole('button', { name: 'Filtro (1)' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Remover Escritório: Silva' }));
    expect(onClear).toHaveBeenCalled();
    rerender(<FilterButton title="Filtros da lista" fields={[{ key: 'office', title: 'Escritório' }]} />);
    expect(screen.queryByText('Escritório')).toBeNull();
  });

  it('no período, a data digitada só vale quando está completa', () => {
    const onChange = vi.fn();
    render(<FilterPeriod label="Criados" from={null} to={null} onChange={onChange} />);
    const from = screen.getByRole('textbox', { name: 'Criados: a partir de' });
    fireEvent.change(from, { target: { value: '03/11' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(from, { target: { value: '03/11/2026' } });
    expect(onChange).toHaveBeenCalledWith({ from: '2026-11-03', to: null });
  });
});

describe('busca das páginas', () => {
  it('sem `onCommit`, é controlada; com `onCommit`, guarda o rascunho e aplica no Enter, ao sair do campo e ao limpar', () => {
    const onCommit = vi.fn();
    render(<SearchBox type="search" inputLabel="Buscar" value="" onCommit={onCommit} commitDelay={0} />);
    const input = screen.getByRole('searchbox', { name: 'Buscar' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'silva' } });
    expect(input.value).toBe('silva');
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).toHaveBeenLastCalledWith('silva');
    fireEvent.change(input, { target: { value: 'costa' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith('costa');
    fireEvent.click(screen.getByRole('button', { name: 'Limpar busca' }));
    expect(onCommit).toHaveBeenLastCalledWith('');
    expect(input.value).toBe('');
  });
});

describe('indicadores', () => {
  it('mostram rótulo, valor no tom do indicador e detalhe; com `to`, o cartão inteiro é o link da listagem filtrada', () => {
    render(
      <MemoryRouter>
        <LinkProvider component={Link}>
          <KpiRow label="Indicadores">
            <Kpi
              label="Vencidas"
              tone="danger"
              value="R$ 10,00"
              hint="2 cobranças"
              to="/superadmin/billing?status=OVERDUE"
            />
            <Kpi label="Carregando" value="" loading />
          </KpiRow>
        </LinkProvider>
      </MemoryRouter>,
    );
    const region = within(screen.getByRole('region', { name: 'Indicadores' }));
    const link = region.getByRole('link', { name: /Vencidas/ });
    expect(link.getAttribute('href')).toBe('/superadmin/billing?status=OVERDUE');
    expect(within(link).getByText('R$ 10,00').closest('[data-slot="kpi-value"]')!.className).toContain(
      'text-destructive',
    );
    expect(within(link).getByText('2 cobranças')).toBeTruthy();
    expect(region.queryByRole('link', { name: /Carregando/ })).toBeNull();
  });
});

describe('cabeçalho, cartão e lista de chave e valor', () => {
  it('o título de etapa sem barra de ações é um h1 que nomeia o formulário', () => {
    render(
      <form aria-labelledby="cadastro">
        <PageTitle display id="cadastro">
          Confirme seu e-mail
        </PageTitle>
      </form>,
    );
    expect(
      within(screen.getByRole('form', { name: 'Confirme seu e-mail' })).getByRole('heading', {
        level: 1,
        name: 'Confirme seu e-mail',
      }),
    ).toBeTruthy();
  });

  it('o cabeçalho de resumo dos detalhes usa o mesmo h1, com mídia, selos, linha de dados, alerta e ações', () => {
    render(
      <MemoryRouter>
        <PageHeader
          back={<BackLink to="/superadmin/accounts" label="Contas e usuários" />}
          media={
            <EntityIcon size="lg">
              <span>E</span>
            </EntityIcon>
          }
          title="Silva Advocacia"
          badges={<Badge tone="success">Ativo</Badge>}
          subtitle="contato@silva.example"
          alert="Suspenso em 01/11/2026."
          actions={<RowMenu label="Mais ações" items={[{ label: 'Suspender' }]} />}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Voltar para Contas e usuários' }).getAttribute('href')).toBe(
      '/superadmin/accounts',
    );
    const summary = within(screen.getByRole('region', { name: 'Resumo' }));
    expect(summary.getByRole('heading', { level: 1, name: 'Silva Advocacia' })).toBeTruthy();
    expect(summary.getByText('Ativo')).toBeTruthy();
    expect(summary.getByText('Suspenso em 01/11/2026.')).toBeTruthy();
    fireEvent.click(summary.getByRole('button', { name: 'Mais ações' }));
    expect(screen.getByRole('menuitem', { name: 'Suspender' })).toBeTruthy();
  });

  it('o menu ⋮ some quando nenhum item está disponível', () => {
    const { container } = render(
      <RowMenu label="Mais ações" items={[{ label: 'Oculto', hidden: true }, { separator: true }]} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('o cartão é uma região nomeada pelo título; `flush` tira o respiro lateral do conteúdo', () => {
    render(
      <Card title="Versão e manutenção" flush>
        <DescriptionList
          inline
          divided
          items={[
            ['Ambiente', 'produção'],
            ['Commit', null],
          ]}
        />
      </Card>,
    );
    const card = screen.getByRole('region', { name: 'Versão e manutenção' });
    expect(card.querySelector('[data-slot="card-content"]')!.className).toContain('px-0');
    const terms = within(card)
      .getAllByRole('term')
      .map((term) => term.textContent);
    expect(terms).toEqual(['Ambiente', 'Commit']);
    // Valor vazio vira travessão.
    expect(
      within(card)
        .getAllByRole('definition')
        .map((value) => value.textContent),
    ).toEqual(['produção', '—']);
  });
});

describe('situação, ícones e blocos de código', () => {
  it('a bolinha de situação tem nome quando não há texto ao lado e é decorativa quando há', () => {
    render(
      <>
        <StatusDot tone="danger" label="Com falha" />
        <span>
          <StatusDot tone="success" />
          Funcionando
        </span>
      </>,
    );
    expect(screen.getByRole('img', { name: 'Com falha' }).getAttribute('data-tone')).toBe('danger');
    expect(document.querySelectorAll('[data-slot="status-dot"][aria-hidden="true"]')).toHaveLength(1);
  });

  it('o ícone da entidade é decorativo, sem fundo, e fica cinza quando o registro está inativo', () => {
    render(
      <EntityIcon active={false}>
        <span>x</span>
      </EntityIcon>,
    );
    const icon = document.querySelector('[data-slot="entity-icon"]')!;
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.className).toContain('text-muted-foreground');
    expect(icon.className).not.toMatch(/\bbg-/);
  });

  it('o bloco de código rola com o teclado e, com nome, vira uma região', () => {
    render(
      <CodeBlock variant="terminal" label="Registro da troca de versão">
        linha 1
      </CodeBlock>,
    );
    const block = screen.getByRole('region', { name: 'Registro da troca de versão' });
    expect(block.tagName).toBe('PRE');
    expect(block.getAttribute('tabindex')).toBe('0');
  });
});

describe('links do design system', () => {
  function Where() {
    const location = useLocation();
    return <output aria-label="Endereço">{location.pathname}</output>;
  }

  it('com o LinkProvider, o BackLink navega pelo roteador; sem ele, é um link comum', async () => {
    render(
      <MemoryRouter initialEntries={['/superadmin/accounts/offices/1']}>
        <LinkProvider component={Link}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  <BackLink to="/superadmin/accounts" label="Contas e usuários" />
                  <Where />
                </>
              }
            />
          </Routes>
        </LinkProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('link', { name: 'Voltar para Contas e usuários' }));
    await waitFor(() => expect(screen.getByLabelText('Endereço').textContent).toBe('/superadmin/accounts'));
    cleanup();
    render(<BackLink to="/app/contacts" label="Contatos" />);
    expect(screen.getByRole('link', { name: 'Voltar para Contatos' }).getAttribute('href')).toBe(
      '/app/contacts',
    );
  });
});

describe('alça de arrastar e carregamento', () => {
  it('a alça de arrastar é um botão só de ícone nomeado pelo que se reordena, sem dica flutuante, e repassa os atributos do dnd-kit', () => {
    const onKeyDown = vi.fn();
    render(<DragHandle label="Reordenar Smart" aria-roledescription="sortable" onKeyDown={onKeyDown} />);
    const handle = screen.getByRole('button', { name: 'Reordenar Smart' });
    expect(handle.getAttribute('aria-roledescription')).toBe('sortable');
    expect(handle.getAttribute('title')).toBeNull();
    expect(handle.getAttribute('data-size')).toBe('icon-sm');
    expect(handle.className).toContain('cursor-grab');
    expect(handle.querySelector('[data-symbol="grip-vertical"]')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.keyDown(handle, { key: ' ' });
    expect(onKeyDown).toHaveBeenCalledOnce();
  });

  it('o desenho do carregamento é decorativo: só o Spinner anuncia, uma vez e em português', () => {
    render(
      <>
        <Button loading>Salvar</Button>
        <Spinner label="Carregando contatos…" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Salvar' }).getAttribute('aria-busy')).toBe('true');
    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0].textContent).toBe('Carregando contatos…');
    expect(screen.queryByLabelText('Loading')).toBeNull();
    for (const icon of document.querySelectorAll('[data-slot="spinner"]'))
      expect(icon.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('abas e tabela', () => {
  it('as abas mostram o contador e a situação, sem mudar o rótulo da aba', () => {
    render(
      <Tabs
        ariaLabel="Seções"
        value="a"
        onChange={vi.fn()}
        items={[
          { key: 'a', label: 'Membros', count: 3 },
          { key: 'z', label: 'Convites', count: 0 },
          { key: 'b', label: 'Cobranças', status: { tone: 'warning', label: '2 em atraso' } },
        ]}
      />,
    );
    const tablist = within(screen.getByRole('tablist', { name: 'Seções' }));
    expect(
      tablist.getByRole('tab', { name: 'Membros' }).querySelector('[data-slot="tab-count"]')!.textContent,
    ).toBe('3');
    // Sem itens, a aba fica sem contador.
    expect(
      tablist.getByRole('tab', { name: 'Convites' }).querySelector('[data-slot="tab-count"]'),
    ).toBeNull();
    expect(
      within(tablist.getByRole('tab', { name: /^Cobranças/ })).getByRole('img', { name: '2 em atraso' }),
    ).toBeTruthy();
  });

  it('a tabela esconde colunas secundárias, esmaece linhas e oferece o menu ⋮ por linha com nome próprio', () => {
    render(
      <Table
        caption="Escritórios"
        rowKey={(r) => r.id}
        rows={[{ id: '1', name: 'Alves', deleted: true }]}
        muted={(r) => r.deleted}
        rowMenuLabel={(r) => `Ações para ${r.name}`}
        rowMenu={() => [{ label: 'Restaurar' }]}
        columns={[
          { key: 'name', header: 'Escritório', render: (r) => r.name },
          { key: 'extra', header: 'Titular', hideBelow: 'xl', render: () => '—' },
        ]}
      />,
    );
    const row = screen.getByText('Alves').closest('tr')!;
    expect(row.className).toContain('opacity-60');
    expect(screen.getByRole('columnheader', { name: 'Titular' }).className).toContain('max-xl:hidden');
    expect(within(row).getByRole('button', { name: 'Ações para Alves' })).toBeTruthy();
  });
});
