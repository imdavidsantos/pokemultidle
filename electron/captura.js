// Modo captura (só em desenvolvimento): grava em arquivo as mensagens do jogo, para descobrir o formato de telas novas.
const fs = require('fs');
const path = require('path');

const IGNORAR = /^(ping|pong|hello|welcome|chat|amigos|campo|batalha|estado|mercado)(\.|$)/;

function setupCaptura({ app, log }) {
  if (app.isPackaged) return;
  const arquivo = path.join(app.getPath('userData'), 'captura-ws.log');
  try { fs.writeFileSync(arquivo, ''); } catch { return; }
  log.info(`Modo captura: ${arquivo}`);

  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() !== 'webview') return;
    wc.once('dom-ready', () => {
      try {
        wc.debugger.attach('1.3');
        wc.debugger.on('message', (_ev, metodo, p) => {
          const sentido = metodo === 'Network.webSocketFrameSent' ? 'ENVIOU' : metodo === 'Network.webSocketFrameReceived' ? 'RECEBEU' : '';
          if (!sentido) return;
          let m; try { m = JSON.parse(p.response.payloadData); } catch { return; }
          if (!m?.t || IGNORAR.test(m.t)) return;
          const texto = JSON.stringify(m, (k, v) => (/token|senha|email|kyc|cpf/i.test(k) ? undefined : v));
          fs.appendFile(arquivo, `${sentido} ${texto.slice(0, 4000)}\n`, () => {});
        });
        wc.debugger.sendCommand('Network.enable').catch((e) => log.warn('captura:', e.message));
      } catch (e) { log.warn('captura:', e.message); }
    });
  });
}

module.exports = { setupCaptura };
