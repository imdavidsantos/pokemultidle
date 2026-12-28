// Modo "Sem jogo": fecha os jogos e mantém as contas conectadas pelo processo principal (o app segue aberto).
const path = require('path');
const { session, webContents, Tray, Menu, nativeImage } = require('electron');
const { criarConta } = require('./farm');

// Multi: não depende de onde o jogo guarda o login. Em cada quadro, derruba a conexão uma vez
// e captura o "hello" que o próprio jogo envia ao reconectar.
const CAPTURAR_MULTI = `(async () => {
  const quadros = [...document.querySelectorAll('section.mt-vaga')].filter((s) => s.querySelector('iframe'));
  const cancelar = [];
  window.__pmmCancelar = () => cancelar.splice(0).forEach((f) => f());
  return Promise.all(quadros.map((s) => new Promise((ok) => {
    const n = parseInt(s.querySelector('.mt-nome .mt-num')?.textContent, 10);
    const w = s.querySelector('iframe').contentWindow;
    const proto = w.WebSocket.prototype, original = proto.send;
    let derrubado = null;
    const fim = (r) => { proto.send = original; clearTimeout(limite); ok({ n, ...r }); };
    const limite = setTimeout(() => fim({}), 45000);
    cancelar.push(() => fim({}));
    proto.send = function (dados) {
      original.call(this, dados);
      let m; try { m = JSON.parse(dados); } catch { return; }
      if (m.t === 'hello' && m.token) fim({ sessao: { nick: m.nick, token: m.token }, dispositivo: m.dispositivo });
      else if (!derrubado) { derrubado = this; this.close(4000); }
    };
  })));
})()`;

function setupSemJogo({ app, ipcMain, obterJanela, log }) {
  let preparadas = [], contas = [];
  let cancelamentos = 0; // sobe a cada "parar", para uma conexão antiga não seguir depois
  const meu = (e) => e.sender === obterJanela()?.webContents;
  const parar = () => { contas.forEach((c) => c.parar()); contas = []; };
  const jogos = () => {
    const sessoes = [session.fromPartition('persist:pokemultidle-multi'), ...[1, 2, 3, 4].map((n) => session.fromPartition(`persist:pokemultidle-slot-${n}`))];
    return webContents.getAllWebContents().filter((w) => !w.isDestroyed() && w.getType() === 'webview' && sessoes.includes(w.session));
  };

  ipcMain.handle('farm:preparar', async (e) => {
    if (!meu(e)) return { ok: false };
    parar(); preparadas = [];
    const restock = {};
    const contas = [], falhas = [];
    const telas = jogos();
    const juntar = (slot, r, agente) => {
      if (r.sessao?.token && r.sessao?.nick) contas.push({ slot, sessao: r.sessao, dispositivo: r.dispositivo, restock: restock[slot] || {}, agente });
      else falhas.push(slot);
    };
    try {
      for (const wc of telas) {
        const agente = wc.getUserAgent();
        if (wc.session === session.fromPartition('persist:pokemultidle-multi')) {
          for (const r of await wc.executeJavaScript(CAPTURAR_MULTI)) juntar(`m${r.n}`, r, agente);
          continue;
        }
        const slot = [1, 2, 3, 4].find((n) => wc.session === session.fromPartition(`persist:pokemultidle-slot-${n}`));
        if (!slot) continue;
        const [bruta, dispositivo] = await wc.executeJavaScript("[localStorage.getItem('sessao'), localStorage.getItem('id-dispositivo')]");
        juntar(slot, { sessao: JSON.parse(bruta || 'null') || undefined, dispositivo }, agente);
      }
      if (falhas.length) return { ok: false, erro: `Não li o login da(s) conta(s): ${falhas.join(', ')}. Nada foi fechado.` };
    } catch (err) { log.warn('sem jogo:', err.message); return { ok: false, erro: 'Não consegui ler as contas.' }; }
    preparadas = contas.splice(0);
    return preparadas.length ? { ok: true } : { ok: false, erro: 'Nenhuma conta logada.' };
  });

  // só conecta depois que os jogos sumirem, para não haver duas sessões da mesma conta
  ipcMain.handle('farm:conectar', async (e) => {
    if (!meu(e)) return { ok: false };
    const vez = cancelamentos;
    for (let i = 0; i < 25 && jogos().length; i++) await new Promise((r) => setTimeout(r, 200));
    if (vez !== cancelamentos) return { ok: false };
    if (jogos().length) return { ok: false, erro: 'Ainda há um jogo aberto.' };
    contas = preparadas.map((c) => criarConta({ ...c, comSniper: false, avisar: () => {} }));
    preparadas = [];
    contas.forEach((c) => c.conectar());
    return { ok: true };
  });

  ipcMain.handle('farm:status', (e) => (meu(e) ? contas.map((c) => ({ ...c.status })) : []));
  // Minimizar = esconder a janela e deixar só o ícone na bandeja (o farm, a Kick e a Twitch continuam)
  let bandeja = null;
  const tirarBandeja = () => { bandeja?.destroy(); bandeja = null; };
  const restaurar = () => { tirarBandeja(); obterJanela()?.show(); obterJanela()?.focus(); };
  ipcMain.handle('farm:minimizar', (e) => {
    if (!meu(e) || bandeja) return;
    const icone = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));
    if (icone.isEmpty()) { obterJanela().minimize(); return; } // sem ícone não esconde: não daria para voltar
    bandeja = new Tray(icone.resize({ width: 16, height: 16 }));
    bandeja.setToolTip('Pokemultidle: Sem jogo');
    bandeja.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir o Pokemultidle', click: restaurar },
      { label: 'Sair', click: () => app.quit() },
    ]));
    bandeja.on('click', restaurar);
    obterJanela().hide();
  });
  app.on('before-quit', tirarBandeja);
  ipcMain.handle('farm:parar', (e) => {
    if (!meu(e)) return;
    cancelamentos++;
    parar(); preparadas = [];
    // solta a captura do Multi que ainda estiver esperando o jogo reconectar
    jogos().forEach((w) => w.executeJavaScript('window.__pmmCancelar?.()').catch(() => {}));
  });
  app.on('before-quit', parar);
}

module.exports = { setupSemJogo };
