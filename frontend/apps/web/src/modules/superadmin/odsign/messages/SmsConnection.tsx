import { useEffect } from 'react';
import { Badge, Banner, Button, Card, Switch } from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { useOds } from '../client';
import { SaveBar, useOdsConfirm } from '../ui';
import { CopyField, Fields, HealthLine, Note, RunButton, SecretField, useCredentials } from './shared';
import { providerState, type SmsProvider } from './types';

const SAVE_FIRST = 'Salve antes de testar: o teste usa as credenciais salvas.';
const anchor = (key: string) => `sms-conexao-${key}`;

/** Credenciais, teste e webhook de cada provedor, na ordem de envio. `focus`: o que a tela mostra ao abrir. */
export function SmsConnection({ providers, focus }: { providers: SmsProvider[]; focus: string | null }) {
  useEffect(() => {
    if (focus) document.getElementById(anchor(focus))?.scrollIntoView({ block: 'start' });
  }, [focus]);
  return (
    <div className="flex flex-col gap-5">
      {providers.map((p) => (
        <div key={p.key} id={anchor(p.key)} className="scroll-mt-20">
          <Provider provider={p} other={providers.find((x) => x.key !== p.key) ?? null} />
        </div>
      ))}
    </div>
  );
}

function Provider({ provider: p, other }: { provider: SmsProvider; other: SmsProvider | null }) {
  const { canWrite } = useOds();
  const ask = useOdsConfirm();
  const form = useCredentials(p.credentials, p.active, p.integration);
  const state = providerState(p);
  const impact = p.env_available
    ? `As credenciais desta tela deixam de valer e os SMS da ${p.label} voltam a usar as credenciais do servidor do ODSign.`
    : other?.configured && other.enabled
      ? `Sem a ${p.label} configurada no servidor do ODSign, todos os SMS (códigos de acesso e de assinatura, convites, lembretes e cobranças) passam a sair só pela ${other.label}, sem reserva.`
      : `Sem a ${p.label} configurada no servidor do ODSign e sem outro provedor pronto, nenhum SMS da plataforma sai: códigos de acesso e de assinatura, convites, lembretes e cobranças, até você ligar de novo.`;
  const save = async () => {
    if (p.active && !form.active) {
      const ok = await ask({
        title: `Desligar a ${p.label} no painel?`,
        body: [impact, 'As credenciais continuam salvas; para voltar, ligue de novo e salve.'],
        confirm: 'Desligar',
        danger: true,
      });
      if (!ok) return;
    } else if (p.active && form.removing) {
      const ok = await ask({
        title: 'Remover o token guardado?',
        body: [
          `Sem o token, os SMS deixam de sair pela ${p.label} até outro ser salvo.`,
          'O valor não volta. Para desfazer, é preciso colar o token de novo.',
        ],
        confirm: 'Remover e salvar',
        danger: true,
      });
      if (!ok) return;
    }
    await form.save();
  };
  const url = p.webhook.url;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <Card
        title={p.label}
        wrapperClassName="xl:col-span-2"
        meta={
          other && (
            <Badge tone={p.position === 1 ? 'primary' : 'neutral'}>
              {p.position === 1 ? 'Principal' : 'Reserva'}
            </Badge>
          )
        }
        footer={
          canWrite && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <RunButton
                size="lg"
                path={`/integracoes/${p.integration}/testar`}
                reason={form.dirty ? SAVE_FIRST : null}
              >
                Testar conexão
              </RunButton>
              <SaveBar
                dirty={form.dirty}
                loading={form.pending}
                onSave={() => void save()}
                onReset={form.reset}
              />
            </div>
          )
        }
      >
        <Fields>
          <Note>
            {!other
              ? 'Leva todos os SMS da plataforma: códigos, convites, avisos e lembretes de cobrança.'
              : p.position === 1
                ? 'Provedor principal: os SMS saem por ele enquanto estiver pronto.'
                : 'Reserva automática: entra quando o principal recusa ou está fora do ar.'}
          </Note>
          <HealthLine
            tone={state.tone}
            label={state.label}
            detail={state.tone === 'success' ? undefined : state.detail}
            testedAt={p.tested_at}
          />
          {p.sandbox && (
            <Banner tone="warning" title="Token de homologação">
              Nada é cobrado e só o celular verificado da conta na {p.label} recebe SMS de verdade. Troque
              pelo token de produção antes de abrir para os clientes.
            </Banner>
          )}
          <div>
            <Switch
              checked={form.active}
              disabled={!canWrite}
              onChange={form.setActive}
              label="Ativa no painel"
            />
            <Note>
              Ligada: usa as credenciais abaixo no lugar das do servidor. Desligada: volta às do servidor do
              ODSign, se houver.
            </Note>
          </div>
          {p.integration === 'smsmais' && (
            <>
              <SecretField
                label="Token da API"
                hint="Painel da SMS Mais › Configurações › API. O de homologação só envia ao celular verificado da conta, sem custo."
                {...form.secret('token')}
              />
              <div>
                <Switch
                  checked={form.flag('long_sms')}
                  disabled={!canWrite}
                  onChange={(v) => form.set('long_sms', v)}
                  label="SMS longo contratado"
                />
                <Note>Sem ele, a SMS Mais aceita até 160 caracteres por SMS e recusa os textos maiores.</Note>
              </div>
            </>
          )}
          <SecretField
            label="Token do webhook"
            regenerates
            hint="Vai no fim da URL do webhook. Com um novo, a URL também muda e precisa ser cadastrada de novo no provedor."
            {...form.secret('webhook_token')}
          />
          <Note>
            Os segredos guardados não aparecem. Em branco, continuam como estão. Ficam cifrados no banco.
          </Note>
        </Fields>
      </Card>
      <Card
        title="Webhook de entrega"
        footer={
          p.integration === 'smsmais' && (
            <Button asChild size="sm" variant="ghost">
              <a href="https://www.smsmais.com/api-sms" target="_blank" rel="noopener noreferrer">
                Documentação da {p.label}
              </a>
            </Button>
          )
        }
      >
        <div className="flex flex-col gap-4">
          <p className="m-0 text-sm text-muted-foreground">
            No painel da {p.label}, em <b>API e Integrações</b>, cadastre esta URL no webhook de entrega
            (deixe o token de lá vazio ou use o mesmo token do fim da URL). As respostas dos destinatários são
            lidas de hora em hora.
          </p>
          <CopyField
            label="URL do webhook"
            value={url}
            shown={url?.replace(/[^/=?]+$/, '••••••••')}
            hint={
              url
                ? 'O fim é secreto e aparece oculto. Copiar leva o endereço completo.'
                : 'Salve as credenciais para gerar a URL (o token secreto vai nela).'
            }
          />
          <Note>
            {p.webhook.last_event_at
              ? `Último aviso ${relative(p.webhook.last_event_at)} (${dateTime(p.webhook.last_event_at)}).`
              : 'Nenhum aviso recebido ainda.'}
          </Note>
        </div>
      </Card>
    </div>
  );
}
