import { useState } from 'react';
import { useStoredFlag } from '@/lib/storedFlag';

/** Altura de uma hora na grade, em px. */
const HOUR_SIZES = [40, 60, 80, 100, 120];
const DEFAULT_HOUR = 60;
const HOUR_KEY = 'orvya:calendar-hour';

const readHour = () => {
  try {
    const value = Number(localStorage.getItem(HOUR_KEY));
    return HOUR_SIZES.includes(value) ? value : DEFAULT_HOUR;
  } catch {
    return DEFAULT_HOUR;
  }
};

/** Painel do calendário: no "Calendário de conteúdo", são os cartões. */
export const useCalendarPanel = () => useStoredFlag('orvya:calendar-panel', true);

/** Como a pessoa prefere ver o calendário, lembrado neste navegador. */
export function useCalendarPrefs() {
  const [weekends, setWeekends] = useStoredFlag('orvya:calendar-weekends', true);
  const [holidays, setHolidays] = useStoredFlag('orvya:calendar-holidays', true);
  const [weekNumbers, setWeekNumbers] = useStoredFlag('orvya:calendar-week-numbers', false);
  const [panel, setPanel] = useCalendarPanel();
  const [hourPx, setHourPx] = useState(readHour);
  const index = HOUR_SIZES.indexOf(hourPx);
  const zoom = (step: -1 | 1) => {
    const next = HOUR_SIZES[index + step];
    if (!next) return;
    setHourPx(next);
    try {
      localStorage.setItem(HOUR_KEY, String(next));
    } catch {
      /* Sem armazenamento, a escolha vale até sair da página. */
    }
  };
  return {
    weekends,
    setWeekends,
    holidays,
    setHolidays,
    weekNumbers,
    setWeekNumbers,
    panel,
    setPanel,
    hourPx,
    zoom,
    canZoomIn: index < HOUR_SIZES.length - 1,
    canZoomOut: index > 0,
  };
}
