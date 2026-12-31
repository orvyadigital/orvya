import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Button, Logo, LogoSymbol } from '@orvya/ui';
import {
  CalendarDays,
  CircleCheck,
  FileText,
  Folder,
  Newspaper,
  Wallet,
  type AppIcon,
} from '@orvya/ui/icons';
import { siteUrl } from '@/lib/siteLinks';
import { OrvyaIA } from '@/modules/captain/OrvyaIA';
import { freeTrial, useAccessSettings } from './accessData';
import { useAccessPreview } from './accessPreview';

const MODULES: readonly { label: string; icon: AppIcon }[] = [
  { label: 'Processos', icon: Folder },
  { label: 'Publicações', icon: Newspaper },
  { label: 'Agenda', icon: CalendarDays },
  { label: 'Documentos', icon: FileText },
  { label: 'Financeiro', icon: Wallet },
];

/** Perfis do Orvya, com o símbolo de cada rede em uma cor só. */
const SOCIAL: readonly { label: string; href: string; mark: ReactNode }[] = [
  {
    label: 'WhatsApp',
    // (45) 3226-2108
    href: 'https://wa.me/554532262108',
    mark: (
      <path
        fill="currentColor"
        transform="translate(2 2) scale(.835)"
        d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"
      />
    ),
  },
  {
    label: 'Instagram',
    href: 'https://www.instagram.com/orvyabr',
    mark: (
      <>
        <g fill="none" stroke="currentColor" strokeWidth={2}>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
        </g>
        <circle cx="17" cy="7" r="1.25" fill="currentColor" />
      </>
    ),
  },
  {
    label: 'Facebook',
    href: 'https://www.facebook.com/orvyabr',
    mark: (
      <path
        fill="currentColor"
        d="M13.5 21.5v-8.2h2.8l.5-3.3h-3.3V7.9c0-1 .5-1.8 1.9-1.8h1.5V3.3c-.3 0-1.3-.2-2.5-.2-2.6 0-4.3 1.6-4.3 4.4V10H7.2v3.3h2.9v8.2z"
      />
    ),
  },
  {
    label: 'YouTube',
    href: 'https://www.youtube.com/@orvyabr',
    mark: (
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M6 5h12a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4zm4 3.8v6.4l5.4-3.2z"
      />
    ),
  },
];

/** Cadastro ou acesso? Pelo endereço e, na prévia do Super Admin (um endereço só), pela tela aberta. */
function useSignupBanner() {
  const { pathname } = useLocation();
  const screen = useAccessPreview()?.screen;
  return screen ? /^(signup|google|apple|provider)-/.test(screen) : pathname.startsWith('/signup');
}

/**
 * Banner à esquerda das telas de acesso, no layout do login da RD Station (31/12/2026, pedido do dono), com a marca e as
 * cores do Orvya: arte escura entre faixas brancas, um recorte arredondado no alto à esquerda e outro embaixo à direita,
 * a chamada com o começo em destaque, o botão para o site, a fileira de ícones e as redes sociais. Some nas telas estreitas (access.css).
 */
export function AccessBanner() {
  const signup = useSignupBanner();
  const offer = freeTrial(useAccessSettings().data?.offer);
  return (
    <aside className="access-banner" aria-label="Sobre o Orvya">
      <div className="access-banner-stage">
        <div className="access-banner-art">
          <span className="access-banner-symbol" aria-hidden>
            <LogoSymbol size={560} tone="white" />
          </span>
          <div className="access-banner-notch" data-corner="top">
            {signup ? <Logo width={104} /> : <OrvyaIA tamanho={34} />}
          </div>
          <div className="access-banner-copy">
            {signup ? (
              <>
                <BannerChips
                  first="Busca pela OAB"
                  firstNote="nos tribunais"
                  second="Publicações com prazo"
                  secondNote="calculado"
                />
                <p className="access-banner-title">
                  {offer ? (
                    <>
                      <em>{offer.trialDays} dias grátis</em> para ter processos, prazos e financeiro em um só
                      lugar
                    </>
                  ) : (
                    <>
                      <em>Informe a OAB</em> e tenha processos, prazos e financeiro em um só lugar
                    </>
                  )}
                </p>
              </>
            ) : (
              <>
                <BannerChips
                  ia
                  first="Orvya IA"
                  firstNote="triagem de publicações"
                  second="Prazo calculado"
                  secondNote="para você conferir"
                />
                <p className="access-banner-title">
                  <em>Orvya IA</em> que lê publicações, calcula prazos e adianta o trabalho do seu escritório
                </p>
              </>
            )}
            <div className="access-banner-foot">
              <Button asChild size="lg">
                <a href={siteUrl('/recursos/')} target="_blank" rel="noreferrer">
                  Veja como o Orvya ajuda você
                </a>
              </Button>
              <div className="access-banner-modules">
                <span>Tudo em um só lugar:</span>
                <ul>
                  {MODULES.map(({ label, icon: Icon }) => (
                    <li key={label} title={label}>
                      <Icon size="sm" aria-hidden />
                      <span className="sr-only">{label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
          <div className="access-banner-notch" data-corner="bottom">
            <ul className="access-banner-social" aria-label="Orvya nas redes sociais">
              {SOCIAL.map(({ label, href, mark }) => (
                <li key={label}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Orvya no ${label}`}
                    title={label}
                  >
                    <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden="true" focusable="false">
                      {mark}
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </aside>
  );
}

/** As duas etiquetas translúcidas ligadas por pontos, acima da chamada. */
function BannerChips(props: {
  ia?: boolean;
  first: string;
  firstNote: string;
  second: string;
  secondNote: string;
}) {
  return (
    <div className="access-banner-chips">
      <BannerChip
        icon={
          props.ia ? <OrvyaIA tamanho={18} tom="branco" rotulo="" /> : <LogoSymbol size={16} tone="white" />
        }
        text={props.first}
        note={props.firstNote}
      />
      <span className="access-banner-dots" aria-hidden />
      <BannerChip icon={<CircleCheck size="sm" aria-hidden />} text={props.second} note={props.secondNote} />
    </div>
  );
}

function BannerChip({ icon, text, note }: { icon: ReactNode; text: string; note: string }) {
  return (
    <span className="access-banner-chip">
      {icon}
      <strong>{text}</strong> <small>{note}</small>
    </span>
  );
}
