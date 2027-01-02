import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react-native';
import { GOOGLE_SVG, GoogleMark, Logo, LogoSymbol, MICROSOFT_SVG, MicrosoftMark } from './Logo';

const PUBLIC = join(__dirname, '../../../frontend/apps/web/public');

test('o logotipo mantém a proporção e se apresenta pelo nome', async () => {
  await render(<Logo width={88} />);
  const logo = screen.getByRole('image', { name: 'Orvya' });
  expect(logo).toHaveStyle({ width: 88 });
  expect(logo.props.style.height).toBeCloseTo(25.6, 1);
});

test('os símbolos ficam fora da leitura de tela', async () => {
  await render(
    <>
      <LogoSymbol />
      <GoogleMark />
      <MicrosoftMark />
    </>,
  );
  expect(screen.queryAllByRole('image')).toHaveLength(0);
});

test.each([
  ['do Google', 'google.svg', GOOGLE_SVG],
  ['da Microsoft', 'microsoft.svg', MICROSOFT_SVG],
])('a marca %s é a do web', (_name, file, mark) => {
  const web = readFileSync(join(PUBLIC, file), 'utf8');
  expect(mark).toBe(
    web
      .replace(/ xmlns="[^"]*"/, '')
      .replace(/>\s+</g, '><')
      .trim(),
  );
});
