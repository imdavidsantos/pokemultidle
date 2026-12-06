// Modo "ultra economia": esconde a janela do app (ícone na bandeja do sistema para voltar) e deixa
// os jogos (<webview>) com backgroundThrottling ligado, para o Chromium parar de pintar enquanto ninguém olha.
// A interface (React) continua sem throttling: sniper, restock e resgates rodam nela e não podem atrasar.
const { Tray, Menu, nativeImage, webContents } = require('electron');

function setupEconomia({ app, ipcMain, iconPath, obterJanela, log }) {
  let ativo = false;
  let tray = null;
  let aoRestaurar = null;

  const janelaViva = () => {
    const j = obterJanela();
    return j && !j.isDestroyed() ? j : null;
  };

  const telasDosJogos = (janela) => webContents.getAllWebContents().filter((wc) => (
    !wc.isDestroyed() && wc.getType() === 'webview' && wc.hostWebContents === janela.webContents
  ));

  const throttling = (janela, ligar) => {
    for (const wc of telasDosJogos(janela)) {
      try { wc.setBackgroundThrottling(ligar); } catch (err) { log.warn('setBackgroundThrottling falhou:', err); }
    }
  };

  function sair(avisarInterface) {
    if (!ativo) return;
    ativo = false;
    if (tray) { try { tray.destroy(); } catch { /* já destruído */ } tray = null; }
    const janela = janelaViva();
    if (!janela) return;
    if (aoRestaurar) { janela.removeListener('restore', aoRestaurar); aoRestaurar = null; }
    throttling(janela, false);
    if (janela.isMinimized()) janela.restore();
    janela.show();
    janela.focus();
    if (avisarInterface) janela.webContents.send('economia:sair');
    log.info('Modo ultra economia desligado');
  }

  function entrar() {
    const janela = janelaViva();
    if (!janela) return { ok: false };
    if (ativo) return { ok: true, modo: tray ? 'oculta' : 'minimizada' };

    try {
      const icone = nativeImage.createFromPath(iconPath);
      if (!icone.isEmpty()) {
        tray = new Tray(icone.resize({ width: 16, height: 16 }));
        tray.setToolTip('Pokemultidle: modo ultra economia');
        tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Sair do modo ultra economia', click: () => sair(true) }]));
        tray.on('click', () => sair(true));
      }
    } catch (err) {
      log.warn('Não consegui criar o ícone da bandeja:', err);
      tray = null;
    }

    ativo = true;
    throttling(janela, true);

    if (tray) {
      janela.hide();
      log.info('Modo ultra economia ligado (janela oculta)');
      return { ok: true, modo: 'oculta' };
    }
    // Plano B: sem ícone na bandeja não dá para voltar de uma janela oculta, então só minimiza
    aoRestaurar = () => sair(true);
    janela.once('restore', aoRestaurar);
    janela.minimize();
    log.info('Modo ultra economia ligado (janela minimizada)');
    return { ok: true, modo: 'minimizada' };
  }

  ipcMain.removeHandler('economia:ultra');
  ipcMain.handle('economia:ultra', (e, ligar) => {
    const janela = janelaViva();
    if (!janela || e.sender !== janela.webContents) return { ok: false };   // só a interface principal pode pedir
    if (ligar) return entrar();
    sair(false);
    return { ok: true };
  });

  app.on('before-quit', () => { if (tray) { try { tray.destroy(); } catch { /* ok */ } tray = null; } });
}

module.exports = { setupEconomia };
