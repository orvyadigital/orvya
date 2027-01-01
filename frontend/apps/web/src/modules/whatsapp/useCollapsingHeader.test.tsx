import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useCollapsingHeader } from './useCollapsingHeader';

function Sample() {
  const { scroller, header } = useCollapsingHeader();
  return (
    <div ref={scroller} data-testid="lista">
      <div ref={header}>Pesquisa</div>
    </div>
  );
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup() {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(2000);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(500);
  render(<Sample />);
  const list = screen.getByTestId('lista');
  const scrollTo = vi.fn();
  list.scrollTo = scrollTo;
  /** A rolagem parou: pelo tempo ou, no navegador que o tem, pelo `scrollend`. */
  const stop = () => {
    vi.advanceTimersByTime(200);
    fireEvent(list, new Event('scrollend'));
  };
  const scroll = (top: number) => {
    list.scrollTop = top;
    fireEvent.scroll(list);
    stop();
  };
  return { list, scroll, stop, scrollTo };
}

it('some por inteiro ao rolar um pouco para baixo e volta por inteiro ao subir até ele', () => {
  const { scroll, scrollTo } = setup();
  scroll(20);
  expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 100 }));
  scroll(600);
  expect(scrollTo).toHaveBeenCalledTimes(1);
  scroll(80);
  expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }));
});

it('com o dedo na tela, espera soltar', () => {
  const { list, scroll, stop, scrollTo } = setup();
  fireEvent.touchStart(list, { touches: [{}] });
  scroll(20);
  expect(scrollTo).not.toHaveBeenCalled();
  fireEvent.touchEnd(list, { touches: [] });
  stop();
  expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 100 }));
});
