import { SettingsSave, SettingsSection, useFormSource } from '@/components/SettingsSection';
import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Field,
  FormRow,
  CircleIconButton,
  Icon,
  MaskedInput,
  Select,
  Skeleton,
  TextInput,
  useToast,
} from '@orvya/ui';
import { cleanCpfCnpj } from '@orvya/shared';
import { ErrorCard } from '@/components/ErrorCard';
import { api, errorMessage } from '@/lib/api';
import { withNewerFields } from '@/lib/forms';
import { useEditorGuard } from '@/lib/useEditorGuard';
import { useIaName } from '@/modules/captain/brand';

export interface LegalSigner {
  name: string;
  oab: string;
  signs: 'ALL' | 'WHEN_INDICATED';
}

export interface LegalProfile {
  signers: LegalSigner[];
  signatureRule: string;
  proxyLetterSigner: string;
  defaultProxy: { name: string; cpf: string };
  payoutAccount: { bank: string; agency: string; account: string; beneficiary: string; document: string };
}

/** Os campos do escritório que a base jurídica do Orvya IA usa nas peças. */
export interface OfficeLegal {
  name: string;
  address: { city?: string } | null;
  legalName?: string | null;
  piecesCity?: string | null;
  legalProfile?: Partial<LegalProfile> | null;
}

const EMPTY: LegalProfile = {
  signers: [],
  signatureRule: '',
  proxyLetterSigner: '',
  defaultProxy: { name: '', cpf: '' },
  payoutAccount: { bank: '', agency: '', account: '', beneficiary: '', document: '' },
};

const profileOf = (p: Partial<LegalProfile> | null | undefined): LegalProfile => ({
  signers: p?.signers ?? [],
  signatureRule: p?.signatureRule ?? '',
  proxyLetterSigner: p?.proxyLetterSigner ?? '',
  defaultProxy: { ...EMPTY.defaultProxy, ...(p?.defaultProxy ?? {}) },
  payoutAccount: { ...EMPTY.payoutAccount, ...(p?.payoutAccount ?? {}) },
});

const SIGNS = [
  { value: 'ALL', label: 'Assina todas' },
  { value: 'WHEN_INDICATED', label: 'Só quando indicado' },
];

/** Configurações › Peças e assinaturas (28/12/2026, pedido do dono; antes, um cartão em Escritório). */
export function OfficeLegalSection() {
  const office = useQuery({
    queryKey: ['office'],
    queryFn: ({ signal }) => api.get<OfficeLegal>('/office', undefined, { signal }),
  });
  const { source, dirty, version, reset } = useFormSource(office.data);
  if (office.isError && !office.data)
    return <ErrorCard error={office.error} onRetry={() => office.refetch()} />;
  return source ? (
    <OfficeLegalForm
      key={version}
      office={source}
      onDirty={(value) => {
        dirty.current = value;
      }}
      onDiscard={reset}
    />
  ) : (
    <Skeleton height={240} />
  );
}

/**
 * Peças e assinaturas: razão social, cidade das peças, signatários, regra de assinatura, preposto padrão e conta para
 * alvará. O Orvya IA usa esses dados nas peças; campo vazio, ele pergunta.
 */
function OfficeLegalForm({
  office,
  onDirty,
  onDiscard,
}: {
  office: OfficeLegal;
  onDirty: (dirty: boolean) => void;
  onDiscard: () => void;
}) {
  const ia = useIaName();
  const toast = useToast();
  const qc = useQueryClient();
  const formId = useId();
  const [legalName, setLegalName] = useState(office.legalName ?? '');
  const [piecesCity, setPiecesCity] = useState(office.piecesCity ?? '');
  const [p, setP] = useState<LegalProfile>(() => profileOf(office.legalProfile));
  // Depois de salvar, a base é o que foi enviado: voltar um campo ao valor da abertura também é uma alteração.
  const base = useRef<{ texts: object; profile: object }>({
    texts: office,
    profile: profileOf(office.legalProfile),
  });
  const save = useMutation({
    mutationFn: async () => {
      const now = await api.get<OfficeLegal>('/office');
      const texts = { legalName, piecesCity };
      const profile = {
        ...p,
        signers: p.signers.filter((s) => s.name.trim()),
        defaultProxy: { ...p.defaultProxy, cpf: cleanCpfCnpj(p.defaultProxy.cpf) },
        payoutAccount: { ...p.payoutAccount, document: cleanCpfCnpj(p.payoutAccount.document) },
      };
      await api.put('/office/legal', {
        ...withNewerFields(texts, base.current.texts, now),
        legalProfile: withNewerFields(profile, base.current.profile, profileOf(now.legalProfile)),
      });
      return { texts, profile };
    },
    onMutate: () => toast.loading('Salvando…'),
    onSuccess: (sent, _v, id) => {
      base.current = sent;
      toast.success('Peças e assinaturas atualizadas.', { id });
      qc.invalidateQueries({ queryKey: ['office'] });
      editor.commit();
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const editor = useEditorGuard({ legalName, piecesCity, p }, save.isPending);
  onDirty(editor.dirty);
  const setSigner = (i: number, patch: Partial<LegalSigner>) =>
    setP((x) => ({ ...x, signers: x.signers.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const setAccount = (patch: Partial<LegalProfile['payoutAccount']>) =>
    setP((x) => ({ ...x, payoutAccount: { ...x.payoutAccount, ...patch } }));
  return (
    <>
      <SettingsSave
        form={formId}
        dirty={editor.dirty}
        loading={save.isPending}
        onDiscard={() => editor.close(onDiscard)}
      />
      <form
        id={formId}
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <SettingsSection
          title="Dados usados nas peças"
          description={`O ${ia} usa estes dados ao redigir peças e documentos. Campo vazio, ele pergunta antes de usar.`}
        >
          <FormRow>
            <Field label="Razão social" htmlFor="ol-legal-name">
              <TextInput
                id="ol-legal-name"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
              />
            </Field>
            <Field
              label="Cidade das peças"
              htmlFor="ol-city"
              hint={`Em "Cidade, 11 de dezembro de 2026". Vazia, vale a cidade da sede${office.address?.city ? ` (${office.address.city})` : ''}.`}
            >
              <TextInput id="ol-city" value={piecesCity} onChange={(e) => setPiecesCity(e.target.value)} />
            </Field>
          </FormRow>
        </SettingsSection>
        <SettingsSection title="Advogados signatários" description="Quem assina as peças e quando.">
          <div className="stack-sm">
            {p.signers.map((s, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2">
                <Field label="Nome" htmlFor={`ol-s-name-${i}`} className="min-w-52 flex-1">
                  <TextInput
                    id={`ol-s-name-${i}`}
                    value={s.name}
                    onChange={(e) => setSigner(i, { name: e.target.value })}
                  />
                </Field>
                <Field label="OAB" htmlFor={`ol-s-oab-${i}`} className="w-40">
                  <TextInput
                    id={`ol-s-oab-${i}`}
                    value={s.oab}
                    placeholder="OAB/PR 00.000"
                    onChange={(e) => setSigner(i, { oab: e.target.value })}
                  />
                </Field>
                <Field label="Assina" htmlFor={`ol-s-signs-${i}`} className="w-48">
                  <Select
                    id={`ol-s-signs-${i}`}
                    value={s.signs}
                    options={SIGNS}
                    onChange={(e) => setSigner(i, { signs: e.target.value as LegalSigner['signs'] })}
                  />
                </Field>
                <CircleIconButton
                  label="Remover signatário"
                  onClick={() => setP((x) => ({ ...x, signers: x.signers.filter((_, j) => j !== i) }))}
                >
                  <Icon name="trash-alt" />
                </CircleIconButton>
              </div>
            ))}
            {p.signers.length < 10 && (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setP((x) => ({ ...x, signers: [...x.signers, { name: '', oab: '', signs: 'ALL' }] }))
                  }
                >
                  Adicionar signatário
                </Button>
              </div>
            )}
            <FormRow>
              <Field
                label="Regra de assinatura"
                htmlFor="ol-rule"
                hint="Vazia: todos os signatários, lado a lado."
              >
                <TextInput
                  id="ol-rule"
                  value={p.signatureRule}
                  onChange={(e) => setP({ ...p, signatureRule: e.target.value })}
                />
              </Field>
              <Field label="Quem assina a carta de preposição" htmlFor="ol-proxy-signer">
                <TextInput
                  id="ol-proxy-signer"
                  value={p.proxyLetterSigner}
                  onChange={(e) => setP({ ...p, proxyLetterSigner: e.target.value })}
                />
              </Field>
            </FormRow>
          </div>
        </SettingsSection>
        <SettingsSection
          title="Preposto padrão"
          description="Quem representa os clientes nas audiências, sem outra indicação."
        >
          <FormRow>
            <Field label="Nome" htmlFor="ol-proxy-name">
              <TextInput
                id="ol-proxy-name"
                value={p.defaultProxy.name}
                onChange={(e) => setP({ ...p, defaultProxy: { ...p.defaultProxy, name: e.target.value } })}
              />
            </Field>
            <Field label="CPF" htmlFor="ol-proxy-cpf">
              <MaskedInput
                id="ol-proxy-cpf"
                mask="cpfCnpj"
                value={p.defaultProxy.cpf}
                onChange={(v) => setP({ ...p, defaultProxy: { ...p.defaultProxy, cpf: v } })}
              />
            </Field>
          </FormRow>
        </SettingsSection>
        <SettingsSection
          title="Conta para alvará"
          description="Usada nos pedidos de levantamento de valores. Confira com cuidado: conta errada causa prejuízo."
        >
          <FormRow>
            <Field label="Banco" htmlFor="ol-bank">
              <TextInput
                id="ol-bank"
                value={p.payoutAccount.bank}
                placeholder="000 - Banco"
                onChange={(e) => setAccount({ bank: e.target.value })}
              />
            </Field>
            <Field label="Agência" htmlFor="ol-agency">
              <TextInput
                id="ol-agency"
                value={p.payoutAccount.agency}
                onChange={(e) => setAccount({ agency: e.target.value })}
              />
            </Field>
            <Field label="Conta" htmlFor="ol-account">
              <TextInput
                id="ol-account"
                value={p.payoutAccount.account}
                onChange={(e) => setAccount({ account: e.target.value })}
              />
            </Field>
            <Field label="Beneficiário" htmlFor="ol-beneficiary">
              <TextInput
                id="ol-beneficiary"
                value={p.payoutAccount.beneficiary}
                onChange={(e) => setAccount({ beneficiary: e.target.value })}
              />
            </Field>
            <Field label="CPF/CNPJ do beneficiário" htmlFor="ol-account-doc">
              <MaskedInput
                id="ol-account-doc"
                mask="cpfCnpj"
                value={p.payoutAccount.document}
                onChange={(v) => setAccount({ document: v })}
              />
            </Field>
          </FormRow>
        </SettingsSection>
      </form>
    </>
  );
}
