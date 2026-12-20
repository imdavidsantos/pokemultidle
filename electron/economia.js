// Modo "ultra economia": esconde a janela do app (ícone na bandeja do sistema para voltar) e deixa
// os jogos (<webview>) com backgroundThrottling ligado, para o Chromium parar de pintar enquanto ninguém olha.
// A interface (React) continua sem throttling: sniper, restock e resgates rodam nela e não podem atrasar.
const { Tray, Menu, nativeImage, webContents } = require('electron');

const TITULO_TRAY = 'Pokemultidle: modo ultra economia';
const INTERVALO_TOOLTIP_MS = 5000;
const formatarMb = (mb) => (mb >= 1000 ? `${(mb / 1000).toFixed(1).replace('.', ',')} GB` : `${mb} MB`);

function setupEconomia({ app, ipcMain, iconPath, obterJanela, obterUso, log }) {
  let ativo = false;
  let tray = null;
  let timerTooltip = null;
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

  const atualizarTooltip = () => {
    if (!tray) return;
    try {
      const uso = obterUso ? obterUso() : null;
      tray.setToolTip(uso && uso.ok
        ? `${TITULO_TRAY}\nRAM ${formatarMb(uso.mb)} · CPU ${uso.cpu}%`
        : TITULO_TRAY);
    } catch (err) { log.warn('Não consegui atualizar o tooltip da bandeja:', err); }
  };

  const pararTooltip = () => {
    if (timerTooltip) { clearInterval(timerTooltip); timerTooltip = null; }
  };

  function sair(avisarInterface) {
    if (!ativo) return;
    ativo = false;
    pararTooltip();
    if (tray) { try { tray.destroy(); } catch { } tray = null; }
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
        tray.setToolTip(TITULO_TRAY);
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
      atualizarTooltip();
      timerTooltip = setInterval(atualizarTooltip, INTERVALO_TOOLTIP_MS);
      janela.hide();
      log.info('Modo ultra economia ligado (janela oculta)');
      return { ok: true, modo: 'oculta' };
    }
    aoRestaurar = () => sair(true);
    janela.once('restore', aoRestaurar);
    janela.minimize();
    log.info('Modo ultra economia ligado (janela minimizada)');
    return { ok: true, modo: 'minimizada' };
  }

  ipcMain.removeHandler('economia:ultra');
  ipcMain.handle('economia:ultra', (e, ligar) => {
    const janela = janelaViva();
    if (!janela || e.sender !== janela.webContents) return { ok: false };
    if (ligar) return entrar();
    sair(false);
    return { ok: true };
  });

  app.on('before-quit', () => { pararTooltip(); if (tray) { try { tray.destroy(); } catch { } tray = null; } });
}

module.exports = { setupEconomia };
