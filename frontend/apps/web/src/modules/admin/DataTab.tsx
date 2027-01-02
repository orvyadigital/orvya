import { useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button, useToast } from '@orvya/ui';
import { SettingsSection } from '@/components/SettingsSection';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { ImportModal as ContactImportModal } from '@/modules/contacts/ImportModal';
import { MatterImportModal } from '@/modules/matters/MatterImportModal';
import { ImportModal as PublicationImportModal } from '@/modules/publications/ImportModal';

type Import = 'contacts' | 'matters' | 'publications';

const EXPORTS: {
  key: 'contacts' | 'matters' | 'activities';
  label: string;
  hint: string;
  file: string;
  query?: Record<string, string>;
}[] = [
  {
    key: 'contacts',
    label: 'Contatos',
    hint: 'Todos os contatos, com documento, telefones, e-mails e endereços.',
    file: 'contatos.xlsx',
  },
  {
    key: 'matters',
    label: 'Processos',
    hint: 'Os processos que você acessa, ativos e encerrados.',
    file: 'processos.xlsx',
    // Sem filtro, a planilha traz só os ativos.
    query: { filters: JSON.stringify({ status: 'ALL' }) },
  },
  {
    key: 'activities',
    label: 'Atividades',
    hint: 'Tarefas, eventos, prazos e audiências.',
    file: 'atividades.xlsx',
  },
];

/** Configurações › Importações e exportações (02/01/2027): num lugar só, o que também se abre na lista de cada módulo. */
export default function DataTab() {
  const perms = usePerms();
  const toast = useToast();
  const qc = useQueryClient();
  const [importing, setImporting] = useState<Import | null>(null);
  const close = () => setImporting(null);
  const imports: { key: Import; label: string; hint: string; hidden?: boolean }[] = [
    { key: 'contacts', label: 'Contatos', hint: 'Planilha em CSV ou XLSX, até 5.000 contatos.' },
    { key: 'matters', label: 'Processos', hint: 'Números CNJ em planilha; os dados vêm do tribunal.' },
    {
      key: 'publications',
      label: 'Publicações',
      hint: 'Arquivo em CSV ou JSON.',
      hidden: !perms.feature('publications') || !perms.can('publications.access'),
    },
  ];
  const download = ({ key, label, file, query = {} }: (typeof EXPORTS)[number]) =>
    void toast
      .promise(api.download(`/${key}/export`, query, file), {
        loading: 'Preparando a planilha…',
        success: `${label}: planilha baixada.`,
      })
      .catch(() => undefined);
  return (
    <div className="flex flex-col gap-4">
      <SettingsSection title="Importar" description="Traga o que o escritório já tem em planilha.">
        <Rows>
          {imports
            .filter((item) => !item.hidden)
            .map((item) => (
              <Row key={item.key} label={item.label} hint={item.hint}>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Importar ${item.label.toLocaleLowerCase('pt-BR')}`}
                  disabled={perms.readOnly}
                  onClick={() => setImporting(item.key)}
                >
                  Importar
                </Button>
              </Row>
            ))}
        </Rows>
      </SettingsSection>
      <SettingsSection
        title="Exportar"
        description={
          <>
            Baixe em planilha do Excel. Para escolher o período e os filtros, use os{' '}
            <Link to="/app/reports">Relatórios</Link>.
          </>
        }
      >
        <Rows>
          {EXPORTS.map((item) => (
            <Row key={item.key} label={item.label} hint={item.hint}>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Exportar ${item.label.toLocaleLowerCase('pt-BR')}`}
                onClick={() => download(item)}
              >
                Exportar
              </Button>
            </Row>
          ))}
        </Rows>
      </SettingsSection>
      {importing === 'contacts' && <ContactImportModal onClose={close} />}
      {importing === 'matters' && <MatterImportModal onClose={close} />}
      {importing === 'publications' && (
        <PublicationImportModal
          onClose={close}
          onDone={() => {
            close();
            void qc.invalidateQueries({ queryKey: ['publications'] });
          }}
        />
      )}
    </div>
  );
}

const Rows = ({ children }: { children: ReactNode }) => (
  <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
);

const Row = ({ label, hint, children }: { label: string; hint: string; children: ReactNode }) => (
  <li className="flex items-center gap-4 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0">
    <div className="min-w-0 flex-1">
      <div className="text-sm font-medium">{label}</div>
      <div className="text-[13px] leading-[18px] text-muted-foreground">{hint}</div>
    </div>
    {children}
  </li>
);
