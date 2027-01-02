import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, DescriptionList } from '@orvya/ui';
import { useOds } from '../client';
import { odsPath } from '../paths';
import { CopyValue } from './CopyValue';
import { AD_EVENTS } from './fields';
import type { IntegrationsProps } from './types';

const External = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);
const Text = ({ children }: { children: ReactNode }) => (
  <p className="m-0 text-sm text-muted-foreground">{children}</p>
);
const Copies = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-3 rounded-lg bg-muted/50 p-4">{children}</div>
);

/** As funções ficam em Planos, que pede a área Cobrança: sem ela, fica só o nome. */
function FunctionsLink() {
  const { has } = useOds();
  return has('plans') ? <Link to={odsPath.functions()}>Planos › Funções</Link> : <>Planos › Funções</>;
}

/** O que a integração faz com os dados, antes dos campos. */
export function NotesBefore({ type, name }: { type: string; name: string }) {
  switch (type) {
    case 'anthropic':
      return (
        <Text>
          Vai à Anthropic só o PDF do envelope, quando quem envia pede. A sugestão de quem assina fica
          guardada até o envio; o texto do documento, nunca. Para usar o crédito mensal do Claude, a chave
          precisa ser da organização ligada ao plano.
        </Text>
      );
    case 'web_risk':
      return (
        <Text>
          Confere o destino de cada link curto ao criar e a cada 7 dias. O perigoso é recusado ou deixa de
          abrir, com aviso à conta e à equipe. Vai ao Google só o domínio e o caminho do endereço.
        </Text>
      );
    case 'google_ads':
      return (
        <Text>
          Vão só os marcos de quem chegou por um clique do Google Ads, até 90 dias depois do clique, com o
          identificador guardado (Origem › Identificadores de clique). Sai o código do clique, o nome da
          conversão, a hora e o valor: nada de nome, e-mail ou celular. Deixe em branco o que não deve ir.
        </Text>
      );
    case 'webhooks':
      return (
        <Text>
          Os webhooks de cada conta são cadastrados pelo cliente em Configurações › API e automações, na aba
          Webhooks. Aqui fica apenas o tempo limite, que vale para todos.
        </Text>
      );
    case 'freetsa':
    case 'digicert':
      return (
        <Text>
          Depois que o PDF final de um envelope é gravado, o ODSign envia à {name}
          {type === 'digicert' ? ', só quando a FreeTSA falha,' : ''} apenas o resumo do arquivo (SHA-256),
          nunca o documento. Confere a resposta, a assinatura e a cadeia da autoridade e guarda o carimbo. Não
          há credenciais: basta ligar.
        </Text>
      );
    default:
      return null;
  }
}

/** Endereços para cadastrar no outro serviço, instruções e números, depois dos campos. */
export function NotesAfter({ type, name, p }: { type: string; name: string; p: IntegrationsProps }) {
  switch (type) {
    case 'github':
      return (
        <DescriptionList
          items={[
            ['Repositório', p.gitRemote?.url ?? 'Nenhum repositório ligado'],
            ['Branch atual', p.gitRemote?.branch ?? '—'],
          ]}
        />
      );
    case 'anthropic': {
      const month = p.ai.month;
      const failed = Number(month?.failed ?? 0);
      return (
        <>
          {month && (
            <DescriptionList
              items={[
                [
                  'Leituras neste mês',
                  `${Number(month.readings).toLocaleString('pt-BR')}${failed ? ` (${failed.toLocaleString('pt-BR')} com falha)` : ''}`,
                ],
                [
                  'Custo estimado no mês',
                  `US$ ${Number(month.cost_usd).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                ],
                [
                  'Tempo médio',
                  `${(Number(month.avg_ms) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`,
                ],
              ]}
            />
          )}
          <Text>
            Depende também da função Preencher com IA, em <FunctionsLink />. Cada conta pode desligá-la em
            Dados da empresa.
          </Text>
        </>
      );
    }
    case 'atende':
      return (
        <>
          <Text>
            O chat aparece com esta integração e a função Atendimento no app ligadas, em <FunctionsLink />. Em
            Configurações, no painel do Atende, cadastre o endereço do ODSign em Chat do app e em Ligação com
            o app.
          </Text>
          {p.integrations.atende?.active && (
            <div>
              <Button asChild variant="outline">
                <Link to={odsPath.support()}>Abrir o painel do Atende</Link>
              </Button>
            </div>
          )}
        </>
      );
    case 'google_drive':
      return (
        <>
          <Copies>
            <CopyValue
              label="URI de redirecionamento autorizado, a mais, no cliente OAuth da integração Login com Google"
              value={p.google.drive_redirect_uri}
            />
            <CopyValue
              label="Restrição da chave por site: o endereço do app"
              value={`${p.google.origin}/*`}
            />
            <CopyValue
              label="Restrição da chave por site: a janela de escolha do Google"
              value="https://docs.google.com/*"
            />
            <Text>
              Na <External href="https://console.cloud.google.com/apis/library">Biblioteca</External>, ative a
              Google Drive API e a Google Picker API, e restrinja a chave às duas. Em{' '}
              <External href="https://console.cloud.google.com/auth/scopes">Acesso a dados</External>,
              acrescente o escopo drive.file, que não é confidencial.
            </Text>
          </Copies>
          <Text>
            {p.integrations.google?.active
              ? 'O cliente OAuth é o da integração Login com Google, que está ligada.'
              : 'Ligue antes a integração Login com Google: o Google Drive usa o cliente OAuth dela.'}{' '}
            Com esta integração ligada, o Google Drive aparece para quem tem a função Google Drive, em{' '}
            <FunctionsLink />.
          </Text>
        </>
      );
    case 'onedrive':
      return (
        <>
          <Copies>
            <CopyValue label="URI de redirecionamento, da plataforma Web" value={p.onedriveRedirect} />
            <Text>
              Em{' '}
              <External href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade">
                Registros de aplicativo
              </External>
              , crie o aplicativo para contas de qualquer organização e contas pessoais da Microsoft. Em
              Permissões de API, acrescente as delegadas do Microsoft Graph: openid, email, profile,
              offline_access e Files.ReadWrite.
            </Text>
            <Text>
              Para as empresas poderem conectar, confirme também a identidade do editor em Identidade visual e
              propriedades: sem ela, a Microsoft costuma pedir a aprovação do administrador de cada empresa.
            </Text>
          </Copies>
          <Text>
            Com esta integração ligada, o OneDrive aparece para quem tem a função OneDrive, em{' '}
            <FunctionsLink />.
          </Text>
        </>
      );
    case 'dropbox':
      return (
        <>
          <Copies>
            <CopyValue
              label="Endereço de retorno, em Settings › OAuth 2 › Redirect URIs"
              value={p.dropboxRedirect}
            />
            <Text>
              No <External href="https://www.dropbox.com/developers/apps">App Console</External>, crie o
              aplicativo com Scoped access e Full Dropbox. Em Permissions, marque account_info.read,
              files.metadata.read, files.content.read e files.content.write, e grave com Submit.
            </Text>
            <Text>
              O aplicativo novo só aceita 50 pessoas conectadas. Para abrir a todos, peça a produção em
              Settings › Apply for production.
            </Text>
          </Copies>
          <Text>
            Com esta integração ligada, o Dropbox aparece para quem tem a função Dropbox, em{' '}
            <FunctionsLink />.
          </Text>
        </>
      );
    case 'google_ads': {
      const saved = p.integrations.google_ads?.credentials ?? {};
      const counts = Array.isArray(p.conversionFeed.counts) ? {} : p.conversionFeed.counts;
      const count = (key: string) => (counts[key] ?? 0).toLocaleString('pt-BR');
      return (
        <Copies>
          {AD_EVENTS.filter((e) => saved[`name_${e.key}`]).map((e) => (
            <CopyValue
              key={e.key}
              label={`Arquivo de importação (HTTPS): ${e.label}`}
              value={p.conversionFeed.url.replace(/\.csv$/, `-${e.key}.csv`)}
            />
          ))}
          <CopyValue label="Usuário do arquivo" value={p.conversionFeed.user} />
          <CopyValue
            label="Senha do arquivo (gerada ao salvar)"
            value={saved.feed_password ? String(saved.feed_password) : null}
            hidden
          />
          <Text>
            No Google Ads: Ferramentas › Central de dados › Conectar produto › HTTPS, uma conexão por ação
            (cada arquivo traz só aquele marco), todo dia.
          </Text>
          <Text>
            Na fila: {count('pending')} · já exportadas: {count('exported')} · sem envio por oposição:{' '}
            {count('skipped')}
          </Text>
        </Copies>
      );
    }
    case 'freetsa':
    case 'digicert': {
      const tsa = p.tsa[type];
      if (!tsa) return null;
      return (
        <>
          <DescriptionList
            items={[
              ['Endereço', <span className="break-all">{tsa.url}</span>],
              [
                'Limite',
                `Um pedido a cada ${(tsa.min_interval_ms / 1000).toLocaleString('pt-BR')} s, na fila, com até ${tsa.tries} tentativas e espera crescente`,
              ],
              [
                `Raiz da ${name} (SHA-256)`,
                <span className="text-xs break-all">{tsa.ca_fingerprint ?? 'ausente'}</span>,
              ],
              ...(type === 'freetsa'
                ? [
                    [
                      'Certificado da autoridade (SHA-256)',
                      <span className="text-xs break-all">{tsa.tsa_fingerprint ?? 'ausente'}</span>,
                    ] as [ReactNode, ReactNode],
                  ]
                : []),
            ]}
          />
          <Text>
            {type === 'digicert'
              ? 'Carimbo independente da ICP-Brasil. A reserva age quando a FreeTSA falha ou está desligada; o envelope, a trilha completa e a verificação pública mostram qual das duas emitiu o carimbo.'
              : 'Carimbo independente da ICP-Brasil. Se a FreeTSA estiver fora do ar, o envelope conclui normalmente e o carimbo sai pela DigiCert, quando ligada, ou fica pendente até a emissão, com a hora real informada pela autoridade.'}
          </Text>
        </>
      );
    }
    case 'icp_seal':
      return (
        <Text>
          Com o selo ligado, o certificado assina o documento assinado (documento e trilha, na conclusão) e o
          comprovante de conclusão: {p.seal.policy}. O certificado e a senha ficam no cofre do selo, abaixo,
          nunca nesta tela.
        </Text>
      );
    case 'google': {
      const homepage = `https://${p.google.domain}/`;
      return (
        <>
          <Copies>
            <CopyValue
              label="URI de redirecionamento autorizado (cliente OAuth do tipo Aplicativo da Web)"
              value={p.google.redirect_uri}
            />
            <CopyValue label="Página inicial pública para Google Auth Platform › Branding" value={homepage} />
            <CopyValue label="Política de privacidade para o Google" value={`${homepage}privacidade`} />
            <Text>
              Verifique o domínio {p.google.domain} no{' '}
              <External href="https://search.google.com/search-console">Search Console</External> com uma
              conta proprietária ou editora do projeto OAuth. Depois confira a página inicial em{' '}
              <External href="https://console.cloud.google.com/auth/branding">Branding</External> e reenvie a
              verificação.
            </Text>
          </Copies>
          <Text>
            Escopos só openid, email e profile (não sensíveis). Para o nome e o logotipo aparecerem na tela do
            Google, faça a verificação da marca. Com a integração ligada, o botão Continuar com o Google
            aparece no login e no cadastro.
          </Text>
        </>
      );
    }
    case 'microsoft':
      return (
        <>
          <Copies>
            <CopyValue label="URI de redirecionamento, da plataforma Web" value={p.microsoftRedirect} />
            <Text>
              Em Configuração de token, acrescente ao token de ID as declarações opcionais email e xms_edov
              (esta, pelo Manifesto). Sem a segunda, as contas de empresa são recusadas: é ela que diz que o
              e-mail é mesmo da pessoa.
            </Text>
          </Copies>
          <Text>
            Permissões só openid, email e profile. O botão Continuar com a Microsoft aparece no login e no
            cadastro com esta integração e a função Entrar com a Microsoft ligadas.
          </Text>
        </>
      );
    case 'apple':
      return (
        <>
          <Copies>
            <CopyValue
              label="App (Bundle ID) com a capacidade Sign in with Apple"
              value={p.apple.bundle_id}
            />
            <Text>
              No{' '}
              <External href="https://developer.apple.com/account/resources/identifiers/list">
                Apple Developer
              </External>
              , ligue Sign in with Apple no identificador do app e crie uma chave (Keys) com o serviço Sign in
              with Apple para este app. Cole aqui o Key ID e o conteúdo do arquivo AuthKey_….p8.
            </Text>
            <CopyValue label="Return URL do Services ID" value={p.apple.redirect_uri} />
            <Text>
              Em Identifiers, crie um Services ID, ligue Sign in with Apple e, em Configure, escolha o app
              acima como Primary App ID, com o domínio e o endereço de retorno deste servidor. A chave é a
              mesma do app.
            </Text>
          </Copies>
          <Text>
            Só nome e e-mail (às vezes o de retransmissão da Apple). Com a integração ligada, o botão da Apple
            aparece no login e no cadastro do app do iPhone e, com o Services ID, também no site.
          </Text>
        </>
      );
    default:
      return null;
  }
}
