import { Field, TextInput } from '@orvya/ui';

/** Client ID e Client Secret de um aplicativo OAuth. O segredo salvo nunca volta: em branco, continua o mesmo. */
export function ClientCredentialsFields({
  idPrefix,
  clientId,
  onClientId,
  invalidId,
  secret,
  onSecret,
  secretSaved,
  secretHint = 'Guardado cifrado; nunca é exibido novamente.',
}: {
  idPrefix: string;
  clientId: string;
  onClientId: (value: string) => void;
  /** O que há de errado no Client ID digitado. */
  invalidId: string | null;
  secret: string;
  onSecret: (value: string) => void;
  secretSaved: boolean;
  secretHint?: string;
}) {
  const error = clientId ? invalidId : null;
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
        required={!secretSaved}
        htmlFor={`${idPrefix}-secret`}
        hint={secretSaved ? 'Deixe em branco para manter o atual.' : secretHint}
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
