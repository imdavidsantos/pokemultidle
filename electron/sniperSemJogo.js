// Roda o MESMO sniper do webview-preload.js (função dentroDaPagina) na conexão do modo "Sem jogo".
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ORIGEM = 'https://pokeidle.io';
const fonte = fs.readFileSync(path.join(__dirname, 'webview-preload.js'), 'utf8');
const motor = fonte.slice(fonte.indexOf('function dentroDaPagina()'), fonte.indexOf('// Roda no preload do webview.'));

function criarSniper(aoEvento) {
  const ouvintes = [];
  const timers = new Set();
  let vivo = true;
  const agendar = (criar) => (fn, ms) => { const t = criar(() => { if (vivo) fn(); }, ms); timers.add(t); return t; };
  class Socket {
    constructor(real) { this.real = real; }
    get readyState() { return this.real.readyState; }
    addEventListener(n, f) { this.real.addEventListener(n, f); }
    send(d) { this.real.send(d); }
  }
  const window = {
    WebSocket: Socket,
    addEventListener: (_n, f) => ouvintes.push(f),
    postMessage: (d) => { if (d?.source === 'PM_TAP') { if (vivo) aoEvento({ tipo: d.tipo, dados: d.dados }); } else ouvintes.forEach((f) => f({ data: d })); },
  };
  vm.runInNewContext(`(${motor})()`, {
    window, console, URL,
    document: { body: null, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    location: { origin: ORIGEM },
    fetch: (u, o) => fetch(new URL(u, ORIGEM), o),
    setTimeout: agendar(setTimeout), setInterval: agendar(setInterval), clearTimeout, clearInterval,
  });
  const configurar = (cfg) => window.postMessage({ source: 'PM_APP', tipo: 'config', cfg });
  return {
    configurar,
    app: (d) => window.postMessage({ ...d, source: 'PM_APP' }),
    // devolve um socket cujo send passa pelo leitor do sniper
    ligar: (real) => new Socket(real),
    parar() { configurar({ enabled: false }); vivo = false; timers.forEach(clearTimeout); },
  };
}

module.exports = { criarSniper };
