// RMT no Multi: o leitor do mercado entra nos quadros assim que o jogo carrega. Roda pela página de fora, que alcança os quadros (mesma origem).

// Chave própria para as contas do Multi, para não misturar com as do modo Contas nos painéis.
export const slotMulti = (n) => `m${n}`;

// Reaproveita o leitor do modo Contas (função dentroDaPagina do webview-preload.js) sem copiar o código.
export function montarLeitor(preload) {
  const inicio = preload.indexOf('function dentroDaPagina()');
  const fim = preload.indexOf('// Roda no preload do webview.');
  if (inicio < 0 || fim < inicio) throw new Error('Leitor do jogo não encontrado no preload');
  return `(() => {
    const fila = [];
    const quadros = () => [...document.querySelectorAll('section.mt-vaga')].map((s) => ({
      n: parseInt(s.querySelector('.mt-nome .mt-num')?.textContent, 10),
      w: s.querySelector('iframe')?.contentWindow,
    })).filter((q) => q.n && q.w);
    const ligar = ({ n, w }) => {
      if (w.__pmmLeitor || !w.location.pathname.startsWith('/app') || !w.document.documentElement) return;
      w.__pmmLeitor = true;
      w.addEventListener('message', (e) => {
        if (e.data?.source === 'PM_TAP') fila.push({ n, tipo: e.data.tipo, dados: e.data.dados });
      });
      ((window, document, location, fetch) => {
        ${preload.slice(inicio, fim)}
        dentroDaPagina();
      })(w, w.document, w.location, w.fetch.bind(w));
    };
    // procura quadros a cada 100 ms para pegar o primeiro pacote do jogo (catálogo e conexão)
    setInterval(() => { for (const q of quadros()) { try { ligar(q); } catch { /* quadro carregando */ } } }, 100);
    window.__pmmRmt = {
      ler() {
        for (const q of quadros()) { try { ligar(q); } catch (e) { console.warn('RMT: quadro', q.n, e); } }
        return fila.splice(0);
      },
      pedir(n, pedido) {
        quadros().find((q) => q.n === n)?.w.postMessage({ source: 'PM_APP', tipo: 'mercado', ...pedido }, '*');
      },
    };
  })()`;
}
