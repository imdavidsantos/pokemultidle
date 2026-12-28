// Modo "ultra economia": esconde a janela do app (ícone na bandeja do sistema para voltar) e deixa
// os jogos (<webview>) com backgroundThrottling ligado, para o Chromium parar de pintar enquanto ninguém olha.
// A interface (React) continua sem throttling: as compras em andamento rodam nela e não podem atrasar.
const { Tray, Menu, nativeImage, webContents, session } = require('electron');
const { textoBandeja } = require('./farm');

const TITULO_TRAY = '⚡Pokemultidle';
const INTERVALO_TOOLTIP_MS = 5000;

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

  // Nome das contas abertas (modo Contas). Aqui "farmando" quer dizer que o jogo da conta está aberto.
  const contasAbertas = async () => {
    const janela = janelaViva();
    if (!janela) return [];
    const lista = await Promise.all(telasDosJogos(janela).map(async (wc) => {
      const slot = [1, 2, 3, 4].find((n) => wc.session === session.fromPartition(`persist:pokemultidle-slot-${n}`));
      if (!slot) return null;
      const nome = await wc.executeJavaScript("JSON.parse(localStorage.getItem('sessao') || 'null')?.nick").catch(() => null);
      return nome ? { slot, nome, estado: 'farmando' } : null;
    }));
    return lista.filter(Boolean).sort((a, b) => a.slot - b.slot);
  };

  const atualizarTooltip = async () => {
    if (!tray) return;
    try {
      const lista = await contasAbertas();
      const uso = obterUso ? obterUso() : null;
      tray?.setToolTip(textoBandeja(lista, uso && uso.ok ? uso : null));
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
