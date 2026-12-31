import { useNavigate } from 'react-router-dom';
import { useSidebar } from '@orvya/ui/shadcn/sidebar';
import { useQuickAdd } from '@/app/quickAdd';
import { useMe, usePerms } from '@/lib/auth';
import { useDrives } from '@/modules/drive/DriveProvider';
import type { DriveKey } from '@/modules/drive/formats';
import { INTEGRATIONS_PATH, integrationHref } from '@/modules/integrations/catalog';
import { openPhoneReminder } from '@/modules/onboarding/phoneReminderState';
import { openWelcomeOab, useWelcomeOabAllowed } from '@/modules/onboarding/welcomeOabState';
import { STEPS, type StepKey } from './steps';

const isStep = (key: StepKey): key is keyof typeof STEPS => key in STEPS;

/** O nome curto de cada passo, na linha do cartão do menu, e o que o clique abre: direto na etapa, sem página no meio. */
export function useOpenStep() {
  const me = useMe();
  const perms = usePerms();
  const navigate = useNavigate();
  const quickAdd = useQuickAdd();
  const drives = useDrives();
  const oabAllowed = useWelcomeOabAllowed();
  const { isMobile, setOpenMobile } = useSidebar();

  const short = (key: StepKey): string => {
    if (isStep(key)) return `${STEPS[key].lead} ${STEPS[key].strong}`;
    return drives.length === 1 ? `Conecte o ${drives[0].service.name}` : 'Conecte a nuvem';
  };

  const connect = (key: DriveKey) => {
    const drive = drives.find(({ service }) => service.key === key);
    // A janela do serviço abre no próprio clique, e o passo se risca sozinho quando ela termina.
    if (drive) void drive.connect();
    else navigate(integrationHref(key));
  };

  const open = (key: StepKey) => {
    // No celular o menu cobre a tela: fecha antes, para a etapa aparecer sozinha.
    if (isMobile) setOpenMobile(false);
    switch (key) {
      case 'cloud':
        return drives.length === 1 ? connect(drives[0].service.key) : navigate(INTEGRATIONS_PATH);
      case 'matters':
        // Nas boas-vindas pendentes, a OAB traz os processos; depois, a busca automática ou o cadastro manual.
        if (oabAllowed && me.user.welcomeOabPending) return openWelcomeOab();
        return quickAdd(perms.feature('lawsuitSearch') ? 'LAWSUIT_SEARCH' : 'MATTER');
      case 'contacts':
        return quickAdd('CONTACT');
      case 'activity':
        return quickAdd('TASK');
      case 'publications':
        return navigate('/app/publications/settings');
      case 'whatsapp':
      case 'odsign':
        return navigate(integrationHref(key));
      case 'charges':
        return navigate(INTEGRATIONS_PATH);
      case 'team':
        return navigate('/app/config/access');
      case 'phone':
        return openPhoneReminder();
      case 'photo':
        return navigate('/app/profile/identification');
      default:
        return connect(key);
    }
  };

  return { short, open, connect };
}
