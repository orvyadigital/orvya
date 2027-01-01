import { useId, useRef, useState } from 'react';
import { Badge, Banner, Button, Card, DescriptionList, Field, Icon, PasswordInput, masks } from '@orvya/ui';
import { viewApiFile } from '@/components/document-viewer';
import { date, dateTime } from '@/lib/format';
import { odsData, useOds, useOdsAction } from '../client';
import { OdsBadge, useOdsConfirm } from '../ui';
import type { SealCertificate, SealCheck, SealInfo } from './types';

const REVOCATION: Record<string, string> = {
  good: 'Não revogado',
  revoked: 'Revogado',
  unknown: 'Não confirmada',
  not_checked: 'Não conferida',
};
const DAY_MS = 86_400_000;
const cnpj = (value: string | null) => (value ? masks.cpfCnpj(value) : '—');

function validity(cert: SealCertificate) {
  if (!cert.not_after) return { expired: false, warning: null };
  const left = Math.floor((Date.parse(cert.not_after) - Date.now()) / DAY_MS);
  const warning =
    left < 0 || left > 30
      ? null
      : left === 0
        ? 'vence hoje'
        : left === 1
          ? 'vence em 1 dia'
          : `vence em ${left} dias`;
  return { expired: left < 0, warning };
}

/** Certificado do selo: dados públicos, envio, troca, remoção, PDF do último teste e o resultado da validação. */
export function SealPanel({ seal, refetch }: { seal: SealInfo; refetch: () => Promise<unknown> }) {
  const { canWrite } = useOds();
  const { run, pending, errors, setErrors } = useOdsAction();
  const ask = useOdsConfirm();
  const input = useRef<HTMLInputElement>(null);
  const fileId = useId();
  const [replacing, setReplacing] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  // O relatório só vem na resposta do envio: relida a página, ele não volta.
  const [report, setReport] = useState<SealCheck[] | null>(seal.report);
  const cert = seal.certificate;
  const status = cert && validity(cert);

  const clear = () => {
    setFile(null);
    setPassword('');
    setErrors({});
    if (input.current) input.current.value = '';
  };
  const submit = async () => {
    if (!file || !password) return;
    const form = new FormData();
    form.append('certificate', file);
    form.append('password', password);
    const show = (flash?: Record<string, unknown>) =>
      setReport(Array.isArray(flash?.sealReport) ? (flash.sealReport as SealCheck[]) : null);
    const result = await run('POST', '/integracoes/selo/certificado', form, {
      loading: 'Conferindo o certificado…',
      onRefused: show,
    });
    // A senha nunca fica no formulário depois do envio, com sucesso ou não.
    setPassword('');
    if (!result) return;
    show(result.flash);
    clear();
    setReplacing(false);
    await refetch();
  };
  const remove = async () => {
    const confirmed = await ask({
      title: 'Remover o certificado do selo?',
      details: cert
        ? [
            { label: 'Certificado', value: cert.subject_name ?? '—' },
            { label: 'Validade', value: `até ${date(cert.not_after)}` },
          ]
        : undefined,
      body: [
        'O arquivo e a senha são apagados do cofre, e o selo é desligado. Não dá para desfazer: para voltar, envie o certificado de novo.',
        'Os comprovantes já selados continuam válidos e não mudam. Os novos envelopes ficam sem selo até outro certificado ser enviado.',
      ],
      confirm: 'Remover certificado',
      danger: true,
    });
    if (confirmed && (await run('DELETE', '/integracoes/selo/certificado'))) {
      setReport(null);
      await refetch();
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Card
        title="Certificado do selo"
        action={
          cert && (
            <>
              {seal.has_sample && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    viewApiFile(odsData('/integracoes/selo/teste.pdf'), { name: 'odsign-teste-selo.pdf' })
                  }
                >
                  PDF do último teste
                </Button>
              )}
              {canWrite && !replacing && (
                <Button size="sm" variant="outline" onClick={() => setReplacing(true)}>
                  Substituir certificado
                </Button>
              )}
              {canWrite && (
                <Button size="sm" variant="destructive" disabled={pending} onClick={() => void remove()}>
                  Remover
                </Button>
              )}
            </>
          )
        }
      >
        <div className="flex flex-col gap-5">
          {cert ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{cert.subject_name}</span>
                <OdsBadge tone={status?.expired ? 'danger' : 'success'}>
                  {status?.expired ? 'Expirado' : cert.status_label}
                </OdsBadge>
                {(cert.is_development || cert.profile) && (
                  <Badge tone={cert.is_development ? 'warning' : 'primary'}>
                    {cert.is_development ? 'Desenvolvimento (fictício)' : cert.profile}
                  </Badge>
                )}
              </div>
              <DescriptionList
                items={[
                  ['Razão social', cert.subject_name],
                  ['CNPJ', cnpj(cert.cnpj)],
                  ['Emissor (AC)', cert.issuer_name],
                  [
                    'Validade',
                    <>
                      {date(cert.not_before)} a {date(cert.not_after)}
                      {status?.warning && <span className="text-warning"> · {status.warning}</span>}
                    </>,
                  ],
                  [
                    'Situação de revogação',
                    `${REVOCATION[cert.revocation_status ?? 'not_checked'] ?? cert.revocation_status}${cert.revocation_checked_at ? ` · conferida em ${dateTime(cert.revocation_checked_at)}` : ''}`,
                  ],
                  ['Senha', cert.password_configured ? 'Configurada' : 'Não configurada'],
                  ['Chave', cert.key_type],
                  [
                    'Enviado por',
                    `${cert.uploaded_by ?? '—'}${cert.uploaded_at ? ` · ${dateTime(cert.uploaded_at)}` : ''}`,
                  ],
                  [
                    'Impressão do certificado (SHA-256)',
                    <span className="text-xs break-all">{cert.fingerprint_sha256 ?? '—'}</span>,
                  ],
                  [
                    'Políticas',
                    <span className="text-xs break-all">{cert.policy_oids.join(', ') || '—'}</span>,
                  ],
                ]}
              />
            </>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">
              Nenhum certificado enviado. O selo só pode ser ligado depois que um certificado ICP-Brasil do
              CNPJ da operadora, selo eletrônico em software (SE-S) ou e-CNPJ A1, passar em todas as
              conferências.
            </p>
          )}
          {canWrite && (!cert || replacing) && (
            <form
              className="flex flex-col gap-4 border-0 border-t border-solid border-border pt-5"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              {cert && (
                <p className="m-0 text-sm text-muted-foreground">
                  O novo certificado é conferido por completo, e sela um PDF de teste, antes de substituir o
                  atual. Envelopes já selados não mudam.
                </p>
              )}
              <Field
                label="Arquivo do certificado (.pfx ou .p12)"
                htmlFor={fileId}
                error={errors.certificate}
                hint="Selo eletrônico em software (SE-S) ou e-CNPJ A1 da ICP-Brasil, do CNPJ da operadora."
              >
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={input}
                    type="file"
                    className="hidden"
                    tabIndex={-1}
                    aria-hidden
                    accept=".pfx,.p12,application/x-pkcs12"
                    onChange={(event) => {
                      setFile(event.target.files?.[0] ?? null);
                      setErrors({});
                    }}
                  />
                  <Button id={fileId} variant="outline" onClick={() => input.current?.click()}>
                    {file ? 'Trocar arquivo' : 'Escolher arquivo'}
                  </Button>
                  <span className="min-w-0 text-sm break-all text-muted-foreground">
                    {file?.name ?? 'Nenhum arquivo escolhido'}
                  </span>
                </div>
              </Field>
              <Field
                label="Senha do arquivo"
                error={errors.password}
                hint="Usada só para abrir o arquivo. Fica cifrada no cofre do selo e nunca é exibida."
              >
                <PasswordInput
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>
              <div className="flex flex-wrap justify-end gap-2">
                {cert && (
                  <Button
                    variant="ghost"
                    disabled={pending}
                    onClick={() => {
                      clear();
                      setReplacing(false);
                    }}
                  >
                    Cancelar
                  </Button>
                )}
                <Button
                  type="submit"
                  loading={pending}
                  disabled={!file || !password}
                  title={
                    !file
                      ? 'Escolha o arquivo do certificado.'
                      : !password
                        ? 'Digite a senha do arquivo.'
                        : undefined
                  }
                >
                  Validar e ativar
                </Button>
              </div>
            </form>
          )}
        </div>
      </Card>
      {!!report?.length && (
        <Card title="Resultado da última validação">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {report.map((c) => (
              <li key={c.key} className="flex items-start gap-2 text-sm">
                <Icon
                  name={c.ok === true ? 'check-circle' : c.ok === false ? 'exclamation-circle' : 'minus'}
                  className={
                    c.ok === true
                      ? 'text-success'
                      : c.ok === false
                        ? 'text-destructive'
                        : 'text-muted-foreground'
                  }
                  aria-label={c.ok === true ? 'Aprovado' : c.ok === false ? 'Reprovado' : 'Não conferido'}
                />
                <span>
                  <span className="font-medium">{c.label}:</span> {c.detail}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {seal.dev_allowed && (
        <Banner tone="warning" title="Ambiente de desenvolvimento">
          Fora de produção, um certificado fictício gerado no servidor também é aceito, para testar o selo. Em
          produção, só as {seal.roots} raízes oficiais da ICP-Brasil valem: o perfil real (SE-S ou e-CNPJ A1),
          o CNPJ, a cadeia oficial e a lista de revogação só são conferidos quando o certificado de produção é
          enviado.
        </Banner>
      )}
      {seal.history.length > 0 && (
        <Card title="Certificados anteriores" flush>
          <ul className="m-0 list-none divide-y divide-border p-0">
            {seal.history.map((h) => (
              <li key={h.id} className="px-5 py-2.5 text-sm">
                <p className="m-0">
                  {h.subject_name} · {cnpj(h.cnpj)} · até {date(h.not_after)}
                </p>
                <p className="m-0 text-xs text-muted-foreground">
                  {h.status_label} por {h.retired_by ?? '—'}
                  {h.retired_at && ` em ${dateTime(h.retired_at)}`}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
