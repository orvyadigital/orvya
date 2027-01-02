import { Field, TextInput } from '@orvya/ui';
import { secretRequired } from './shared';

/**
 * Client ID e Client Secret de um aplicativo OAuth. O segredo salvo nunca volta: em branco, continua o mesmo, desde que o
 * Client ID também continue.
 */
export function ClientCredentialsFields({
  idPrefix,
  clientId,
  onClientId,
  invalidId,
  secret,
  onSecret,
  current,
  secretHint = 'Guardado cifrado; nunca é exibido novamente.',
}: {
  idPrefix: string;
  clientId: string;
  onClientId: (value: string) => void;
  /** O que há de errado no Client ID digitado. */
  invalidId: string | null;
  secret: string;
  onSecret: (value: string) => void;
  /** As credenciais salvas. */
  current: { clientId: string | null; secretMasked: string | null };
  secretHint?: string;
}) {
  const error = clientId ? invalidId : null;
  const required = secretRequired(current, clientId);
  const keep = required
    ? 'O Client ID mudou: informe o segredo dele.'
    : 'Deixe em branco para manter o atual.';
  return (
    <>
      <Field label="Client ID" required htmlFor={`${idPrefix}-id`} error={error}>
        <TextInput
          id={`${idPrefix}-id`}
          autoComplete="off"
          value={clientId}
          onChange={(e) => onClientId(e.target.value)}
          invalid={!!error}
        />
      </Field>
      <Field
        label="Client Secret"
        required={required}
        htmlFor={`${idPrefix}-secret`}
        hint={current.secretMasked ? keep : secretHint}
      >
        <TextInput
          id={`${idPrefix}-secret`}
          type="password"
          autoComplete="new-password"
          value={secret}
          onChange={(e) => onSecret(e.target.value)}
        />
      </Field>
    </>
  );
}
