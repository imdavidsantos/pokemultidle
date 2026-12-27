import { montarScript } from '../accounts/ultraJogo';

// Modo Leve no Multi: liga o ultra economia do próprio jogo dentro de cada quadro.
// Só desfaz nos quadros em que fomos nós que ligamos.
export function scriptLeve(ligar) {
  const roda = (alvo) => `((document, window) => ${montarScript(alvo).trim().replace(/;$/, '')})(q.contentDocument, q.contentWindow)`;
  return `(async () => {
    for (const q of document.querySelectorAll('section.mt-vaga iframe')) {
      try {
        const w = q.contentWindow;
        if (${ligar} && w.__pmmLeve === undefined) {
          const r = await ${roda(true)};
          w.__pmmLeve = !r.antes;
        } else if (!${ligar} && w.__pmmLeve !== undefined) {
          if (w.__pmmLeve) await ${roda(false)};
          delete w.__pmmLeve;
        }
      } catch { /* quadro sem login ou ainda carregando: tenta de novo depois */ }
    }
  })()`;
}
