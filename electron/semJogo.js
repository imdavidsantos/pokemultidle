// Modo "Sem jogo": fecha os jogos e mantém as contas conectadas pelo processo principal (o app segue aberto).
const path = require('path');
const { session, webContents, Tray, Menu, nativeImage } = require('electron');
const { criarConta, textoBandeja } = require('./farm');
const processoFarm = require('./processoFarm');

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

function setupSemJogo({ app, ipcMain, obterJanela, abrirJanela, obterMiners, obterTokens, obterUso, log }) {
  let preparadas = [], contas = [], lote = [];
  let fechando = false;
  let desde = 0; // quando o Sem jogo começou (a janela nova precisa saber)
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
    desde = Date.now();
    lote = preparadas; // o "App fechado" entrega estas sessões ao Node
    preparadas = [];
    contas.forEach((c) => c.conectar());
    return { ok: true };
  });

  ipcMain.handle('farm:status', (e) => (meu(e) ? contas.map((c) => ({ ...c.status, desde })) : []));
  ipcMain.handle('farm:detalhes', (e, slot) => (meu(e) ? contas.find((c) => c.status.slot === slot)?.detalhes() ?? null : null));
  ipcMain.handle('farm:historico', (e, slot, pagina, tipo) => (meu(e) ? contas.find((c) => c.status.slot === slot)?.historico(pagina, tipo) ?? null : null));
  let bandeja = null, timerDica = null;
  const tirarBandeja = () => { clearInterval(timerDica); bandeja?.destroy(); bandeja = null; };
  const restaurar = () => {
    tirarBandeja();
    const janela = obterJanela();
    if (!janela || janela.isDestroyed()) {
      // os jogos vão abrir de novo: solta as conexões daqui para não haver duas sessões. Os miners não são tocados.
      parar();
      return abrirJanela();
    }
    if (janela.isMinimized()) janela.restore();
    janela.show();
    janela.focus();
  };
  // Cria o ícone na bandeja. Sem ícone, só minimiza (não daria para voltar) e devolve false.
  const criarBandeja = (janela) => {
    const icone = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));
    if (icone.isEmpty()) { janela.minimize(); return false; }
    bandeja = new Tray(icone.resize({ width: 16, height: 16 }));
    const atualizar = () => bandeja?.setToolTip(textoBandeja(contas.map((c) => c.status), obterUso().ok ? obterUso() : null));
    atualizar();
    timerDica = setInterval(atualizar, 2000);
    bandeja.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir o Pokemultidle', click: restaurar },
      { label: 'Parar tudo e sair', click: () => app.quit() },
    ]));
    bandeja.on('click', restaurar);
    return true;
  };
  // Esconder = a janela continua carregada, só some da tela (volta na hora)
  ipcMain.handle('farm:esconder', (e) => {
    if (!meu(e) || bandeja) return;
    const janela = obterJanela();
    if (criarBandeja(janela)) janela.hide();
  });
  // "App fechado" = o Electron encerra por completo; um processo só do Node assume as contas e os miners
  ipcMain.handle('farm:fechar-app', async (e) => {
    if (!meu(e) || !contas.length || fechando) return { ok: false };
    fechando = true;
    const r = await processoFarm.iniciar(app, { lote, miners: obterMiners(), tokens: obterTokens() });
    if (!r.ok) { fechando = false; log.warn('app fechado:', r.erro); return r; }
    require('./presence/processo').trocar(); // fechar agora não desliga os miners
    log.info('App fechado: o Node assumiu, encerrando o Electron');
    setImmediate(() => app.quit()); // o before-quit para as conexões daqui
    return r;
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

  return { restaurar };
}

module.exports = { setupSemJogo };
