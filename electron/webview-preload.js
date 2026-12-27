// Roda DENTRO de cada conta (webview), antes do jogo carregar, a cada página/navegação.
// 1) Lê do WebSocket do jogo só a lista de canais parceiros da Twitch e da Kick (não envia nada ao jogo)
// 2) Controle de volume para WebAudio e <audio>/<video>
const { ipcRenderer, webFrame } = require('electron');

// ====================== CANAIS PARCEIROS ======================
function dentroDaPagina() {
  const WS = window.WebSocket;
  const originalSend = WS.prototype.send;
  const emitir = (tipo, dados) => window.postMessage({ source: 'PM_TAP', tipo, dados }, '*');
  let ultimoParceiros = '';
  let ultimoParceirosTwitch = '';

  function processar(p) {
    const est = p.estado || (p.payload && p.payload.estado) || (p.t === 'estado' ? p : null);

    // canais parceiros da Kick: vêm no estado do jogo (estado.kick.oficiais). Só avisa o app quando a lista muda.
    const kk = est && est.kick;
    if (kk && Array.isArray(kk.oficiais) && kk.oficiais.length) {
      const oficiais = kk.oficiais
        .filter((o) => o && typeof o.slug === 'string' && o.slug)
        .map((o) => ({ slug: o.slug, nome: String(o.nome || o.slug), ativo: o.ativo !== false, aoVivo: !!o.aoVivo }));
      const resumo = JSON.stringify(oficiais.map((o) => [o.slug, o.ativo]));
      if (resumo !== ultimoParceiros) {
        ultimoParceiros = resumo;
        emitir('kickParceiros', { oficiais });
      }
    }

    // canais parceiros da Twitch: vêm no estado do jogo (estado.twitch.oficiais, com `login`). Só avisa o app quando a lista muda.
    // Manda `slug` (= login) para o app tratar igual à Kick.
    const tw = est && est.twitch;
    if (tw && Array.isArray(tw.oficiais) && tw.oficiais.length) {
      const oficiais = tw.oficiais
        .filter((o) => o && typeof o.login === 'string' && o.login)
        .map((o) => ({ slug: o.login, nome: String(o.nome || o.login), ativo: o.ativo !== false, aoVivo: !!o.aoVivo }));
      const resumo = JSON.stringify(oficiais.map((o) => [o.slug, o.ativo]));
      if (resumo !== ultimoParceirosTwitch) {
        ultimoParceirosTwitch = resumo;
        emitir('twitchParceiros', { oficiais });
      }
    }
  }

  function observar(sock) {
    if (sock.__pmTap) return;
    sock.__pmTap = true;
    sock.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string') return;
      try { processar(JSON.parse(ev.data) || {}); } catch (_) { /* só leitura; nunca atrapalha o jogo */ }
    });
  }

  try {
    window.WebSocket = function (...args) {
      const sock = new WS(...args);
      observar(sock);
      return sock;
    };
    window.WebSocket.prototype = WS.prototype;
    Object.assign(window.WebSocket, { CONNECTING: WS.CONNECTING, OPEN: WS.OPEN, CLOSING: WS.CLOSING, CLOSED: WS.CLOSED });
  } catch (_) { /* segue com o hook do send */ }
  // reserva: pega sockets que já existiam antes do hook
  WS.prototype.send = function (...a) { observar(this); return originalSend.apply(this, a); };
}

// Roda no preload do webview.
function instalarGameTap() {
  const avisarApp = (tipo, dados) => ipcRenderer.sendToHost('pm-tap', { tipo, dados: dados || {} });

  // 1) escuta primeiro: assim nada que a página mandar ao ser injetada se perde
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.source === 'PM_TAP') avisarApp(d.tipo, d.dados);   // página -> app React
  });
  // 2) avisa o app que o preload carregou
  avisarApp('preload');

  // 3) injeta o leitor no mundo principal, antes de o jogo abrir o WebSocket
  try {
    Promise.resolve(webFrame.executeJavaScript(`(${dentroDaPagina.toString()})()`))
      .catch((err) => avisarApp('erro', { etapa: 'injetar', msg: String((err && err.message) || err) }));
  } catch (err) {
    avisarApp('erro', { etapa: 'injetar', msg: String((err && err.message) || err) });
  }
}

try {
  instalarGameTap();
} catch (err) {
  ipcRenderer.sendToHost('pm-tap', {
    tipo: 'erro',
    dados: { etapa: 'instalar', msg: String((err && err.message) || err) },
  });
}

// ====================== VOLUME ======================
const PATCH = `(() => {
  if (window.__pmInstalled) return;
  window.__pmInstalled = true;
  let master = 1;

  // WebAudio: redireciona o destination para um GainNode mestre
  const Base = window.BaseAudioContext;
  let applyWebAudio = () => {};
  if (Base) {
    const desc = Object.getOwnPropertyDescriptor(Base.prototype, 'destination');
    const masters = new Set();   // WeakRef de GainNode: não segura contextos de áudio que o jogo já descartou
    const byCtx = new WeakMap();
    Object.defineProperty(Base.prototype, 'destination', {
      configurable: true,
      get() {
        let g = byCtx.get(this);
        if (!g) {
          const real = desc.get.call(this);
          g = this.createGain();
          g.gain.value = master;
          g.connect(real);
          byCtx.set(this, g);
          masters.add(new WeakRef(g));
        }
        return g;
      },
    });
    applyWebAudio = () => masters.forEach((ref) => {
      const g = ref.deref();
      if (!g) { masters.delete(ref); return; }
      g.gain.value = master;
    });
  }

  // <audio>/<video>: volume final = volume do jogo x volume mestre
  const vol = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
  const bases = new WeakMap();
  const medias = new Set();   // WeakRef de <audio>/<video>: antes era Set de elementos e cada efeito sonoro ficava preso na memória para sempre
  const vistos = new WeakSet();
  const lembrar = (el) => { if (vistos.has(el)) return; vistos.add(el); medias.add(new WeakRef(el)); };
  const clamp = (n) => Math.max(0, Math.min(1, n));
  if (vol) {
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
      configurable: true,
      get() { return bases.has(this) ? bases.get(this) : vol.get.call(this); },
      set(v) {
        bases.set(this, v);
        lembrar(this);
        vol.set.call(this, clamp(v * master));
      },
    });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      lembrar(this);
      if (!bases.has(this)) bases.set(this, vol.get.call(this));
      vol.set.call(this, clamp(bases.get(this) * master));
      return play.apply(this, arguments);
    };
  }

  window.__pmSetVolume = (v) => {
    master = clamp(Number(v));
    applyWebAudio();
    medias.forEach((ref) => {
      const el = ref.deref();
      if (!el) { medias.delete(ref); return; }   // já foi coletado: tira a entrada
      const base = bases.has(el) ? bases.get(el) : 1;
      vol.set.call(el, clamp(base * master));
    });
    document.querySelectorAll('audio,video').forEach((el) => {
      if (!bases.has(el)) bases.set(el, vol.get.call(el));
      lembrar(el);
      vol.set.call(el, clamp(bases.get(el) * master));
    });
  };
})();`;

// Injeta direto no mundo principal da página (funciona com ou sem contextIsolation e ignora CSP)
try {
  webFrame.executeJavaScript(PATCH);
} catch (e) {
  /* ignora */
}

// O app envia o volume por IPC: webview.send('pm-volume', 0.5)
ipcRenderer.on('pm-volume', (_event, v) => {
  webFrame
    .executeJavaScript(`window.__pmSetVolume && window.__pmSetVolume(${Number(v)})`)
    .catch(() => {});
});