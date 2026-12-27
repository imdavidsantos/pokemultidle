import { SCRIPT } from '../vale/copiarFicha';
import { montarScript } from '../accounts/ultraJogo';

// Roda algo dentro do quadro da conta n (número que aparece na barra).
const noQuadro = (n, corpo) => `(async () => {
  const sec = [...document.querySelectorAll('section.mt-vaga')]
    .find((s) => parseInt(s.querySelector('.mt-nome')?.textContent, 10) === ${Number(n)});
  const q = sec?.querySelector('iframe');
  if (!q) throw new Error('Quadro não encontrado');
  return await ${corpo};
})()`;

export const scriptFicha = (n) => noQuadro(n, `((document, navigator, KeyboardEvent) => ${SCRIPT.trim()}(
  { openSel: '#ativo-card', closeSel: '#ficha-fechar' }))(q.contentDocument, q.contentWindow.navigator, q.contentWindow.KeyboardEvent)`);

export const scriptRaio = (n) => noQuadro(n,
  `((document, window) => ${montarScript(null).trim().replace(/;$/, '')})(q.contentDocument, q.contentWindow)`);
