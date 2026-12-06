import { executarNoWebview } from '../../shared/webview';

// O "Modo ULTRA Economia" do jogo (app.js, carregado como módulo: as funções não são acessíveis de fora).
// O interruptor #cfg-ultra, na tela de configurações, chama escolherUltra(ligando) e o jogo liga/desliga o modo
// na hora (sincronizarUltra), sem recarregar. Então o app faz o mesmo que um clique seu:
// abre as configurações do jogo, clica no interruptor e fecha a tela. Tudo no mesmo instante (um único script,
// sem pintar a tela no meio), então a tela de configurações nem chega a aparecer.
const CHAVE = 'cfg-ultra';

// Roda DENTRO da página do jogo. alvo: true = ligar, false = desligar, null = alternar.
// Devolve { antes, ligado }: o estado de antes e o de depois (true = ligado).
const montarScript = (alvo) => `
(async () => {
  const chave = ${JSON.stringify(CHAVE)};
  const alvo = ${JSON.stringify(alvo)};
  const lido = () => localStorage.getItem(chave) === '1';
  const antes = lido();
  if (alvo !== null && alvo === antes) return { antes, ligado: antes };   // já está como pedido: não mexe em nada
  const visivel = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

  const jaAberto = visivel(document.getElementById('cfg-corpo'));   // se você já estava nas configurações, deixa aberto

  // 1) abre a tela de configurações do jogo (botão com o ícone config.png)
  if (!jaAberto) {
    const abrir = [...document.querySelectorAll('button img[src*="config"]')].map((i) => i.closest('button')).find(Boolean);
    if (!abrir) throw new Error('Não achei o botão de configurações do jogo (a conta está logada?)');
    abrir.click();
  }

  // 2) interruptor do modo ULTRA (normalmente já existe na hora; espera até 1 s se a tela abrir devagar)
  let botao = document.getElementById('cfg-ultra');
  for (let i = 0; i < 20 && !botao; i++) { await esperar(50); botao = document.getElementById('cfg-ultra'); }
  if (!botao) throw new Error('Não achei o interruptor do modo ULTRA nas configurações');
  botao.click();   // o jogo chama escolherUltra e aplica o modo na hora

  // 3) fecha a tela de configurações (ligando, o próprio jogo já fecha)
  if (!jaAberto) {
    const fechar = () => {
      const host = document.getElementById('cfg-corpo');
      if (!visivel(host)) return true;
      let el = host;
      for (let n = 0; el && el !== document.body && n < 5; n++, el = el.parentElement) {
        const x = el.querySelector('[data-fechar],[data-modal-fechar],.modal-fechar,.modal-x,.fechar,[aria-label*="echar" i],[aria-label*="lose" i],[title*="echar" i]');
        if (x) { x.click(); break; }
      }
      if (visivel(document.getElementById('cfg-corpo'))) {
        const tecla = () => new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true });
        for (const alvo of [document.activeElement, document, window]) alvo?.dispatchEvent?.(tecla());
      }
      return !visivel(document.getElementById('cfg-corpo'));
    };
    if (!fechar()) { await esperar(100); fechar(); }
  }

  return { antes, ligado: lido() };
})()
`;

// Liga (true) ou desliga (false) o modo ULTRA do jogo sem reiniciar a página.
// Devolve { antes, ligado }. Rejeita se o jogo ainda não está pronto (carregando ou sem login).
export async function definirUltraDoJogo(webview, alvo) {
  const r = await executarNoWebview(webview, montarScript(!!alvo));
  return { antes: !!r?.antes, ligado: !!r?.ligado };
}

// Inverte o modo ULTRA do jogo sem reiniciar a página. Devolve true se ficou ligado, false se desligado.
export async function alternarUltraDoJogo(webview) {
  const r = await executarNoWebview(webview, montarScript(null));
  return !!r?.ligado;
}
