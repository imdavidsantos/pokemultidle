const { app, BrowserWindow, shell, dialog, ipcMain, webContents, session, safeStorage, clipboard } = require('electron');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');
const fs = require('fs');
const { setupTwitchPresence, tokenValido: tokenValidoTwitch } = require('./presence/twitch');
const { setupKickPresence, tokenValido: tokenValidoKick } = require('./presence/kick');
const { setupTokenVault } = require('./tokenVault');
const { urlExternaPermitida } = require('./linksExternos');
const { setupEconomia } = require('./economia');
const { setupMemoria } = require('./memoria');
const processoFarm = require('./processoFarm');
const processoMiners = require('./presence/processo');

if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), 'pokemultidle-dev'));
}

const isDev = process.env.NODE_ENV === 'development';
const ABRIR_DEVTOOLS = false;
const VER_DESEMPENHO = false;

const ORIGEM_JOGO = 'https://pokeidle.io';
const ORIGENS_WEBVIEW = [ORIGEM_JOGO, 'https://pokeidleguide.io'];
const PRELOAD_JOGO = path.resolve(__dirname, 'webview-preload.js');
const ehPreloadDoJogo = (v) => {
  if (!v) return false;
  try {
    const p = String(v).startsWith('file:') ? fileURLToPath(v) : String(v);
    return path.resolve(p).toLowerCase() === PRELOAD_JOGO.toLowerCase();
  } catch { return false; }
};

const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
const PRIMEIRA_CHECAGEM_MS = 8000;
const FALHAS_PARA_AVISAR = 3;

const PASTA_LOGS = path.join(app.getPath('userData'), 'logs');
const ARQ_LOG = path.join(PASTA_LOGS, 'main.log');
const LOG_MAX_BYTES = 512 * 1024;

const texto = (a) => {
  if (a instanceof Error) return a.stack || a.message;
  if (typeof a === 'string') return a;
  try { return JSON.stringify(a); } catch { return String(a); }
};

function escrever(nivel, args) {
  const linha = `${new Date().toISOString()} [${nivel}] ${args.map(texto).join(' ')}\n`;
  try {
    fs.mkdirSync(PASTA_LOGS, { recursive: true });
    try { if (fs.statSync(ARQ_LOG).size > LOG_MAX_BYTES) fs.renameSync(ARQ_LOG, `${ARQ_LOG}.old`); } catch { }
    fs.appendFileSync(ARQ_LOG, linha);
  } catch { }
}

const log = {
  info: (...a) => { console.log(...a); escrever('info', a); },
  warn: (...a) => { console.warn(...a); escrever('warn', a); },
  error: (...a) => { console.error(...a); escrever('error', a); },
};

function abrirExterno(url) {
  if (!urlExternaPermitida(url)) {
    log.warn(`Link externo bloqueado: ${url}`);
    return;
  }
  shell.openExternal(url).catch((err) => log.warn('Não consegui abrir o link externo:', err));
}

const ARQ_ESTADO = path.join(app.getPath('userData'), 'saude.json');

function lerEstado() {
  try { return JSON.parse(fs.readFileSync(ARQ_ESTADO, 'utf8')); } catch { return {}; }
}

function salvarEstado(patch) {
  const novo = { ...lerEstado(), ...patch };
  try { fs.writeFileSync(ARQ_ESTADO, JSON.stringify(novo)); } catch (err) { log.warn('Não consegui gravar saude.json:', err); }
  return novo;
}

function verificarSaude() {
  const est = lerEstado();
  const versao = app.getVersion();
  const avisos = [];

  if (est.iniciando) {
    avisos.push(`A última abertura (versão ${est.versaoIniciada || '?'}) não terminou de carregar a interface.`);
  }
  if (est.instalando) {
    if (est.instalando.para === versao) {
      log.info(`Atualização aplicada com sucesso: ${est.instalando.de} -> ${versao}`);
    } else {
      avisos.push(`A atualização para a versão ${est.instalando.para} não foi aplicada: o app continua na versão ${versao}.`);
    }
  }

  salvarEstado({ iniciando: true, versaoIniciada: versao, instalando: undefined });
  log.info(`Abrindo Pokemultidle ${versao} (${app.isPackaged ? 'instalado' : 'dev'})`);
  return avisos;
}

async function mostrarAvisos(avisos) {
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    buttons: ['Abrir pasta de logs', 'Continuar'],
    defaultId: 1,
    cancelId: 1,
    title: 'Aviso do Pokemultidle',
    message: avisos.join('\n\n'),
    detail: `Detalhes técnicos no log:\n${ARQ_LOG}`,
  });
  if (response === 0) shell.openPath(PASTA_LOGS);
}

let avisouErroGlobal = false;
process.on('uncaughtException', (err) => {
  log.error('uncaughtException:', err);
  if (!avisouErroGlobal && app.isReady()) {
    avisouErroGlobal = true;
    dialog.showErrorBox('Erro inesperado', `${err?.message || err}\n\nLog: ${ARQ_LOG}`);
  }
});
process.on('unhandledRejection', (r) => log.error('unhandledRejection:', r));

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (err) {
  log.error('Não consegui carregar o electron-updater (confira se ele está em "dependencies" do package.json):', err);
}

function motivoSemAtualizador() {
  if (!autoUpdater) return 'o módulo de atualização não está no pacote instalado';
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) {
    return 'o pacote não tem o app-update.yml (build sem "publish" configurado)';
  }
  return null;
}

function manualCheck() {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => finish({ status: 'error', message: 'timeout' }), 20000);

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      autoUpdater.removeListener('update-available', onAvailable);
      autoUpdater.removeListener('update-not-available', onNone);
      autoUpdater.removeListener('error', onError);
      resolve(result);
    };
    const onAvailable = (info) => finish({ status: 'available', version: info.version });
    const onNone = () => finish({ status: 'none' });
    const onError = (err) => finish({ status: 'error', message: String(err?.message || err) });

    autoUpdater.on('update-available', onAvailable);
    autoUpdater.on('update-not-available', onNone);
    autoUpdater.on('error', onError);
    autoUpdater.checkForUpdates().catch(onError);
  });
}

// Chamado uma vez só: a janela pode ser fechada e recriada.
function setupAutoUpdate() {
  let busy = false;
  let dismissed = false;
  let readyToInstall = false;
  let baixando = false;
  let versaoBaixada = null;
  let falhasChecagem = 0;
  let avisouFalhas = false;
  let ultimoPct = -1;

  const motivo = app.isPackaged ? motivoSemAtualizador() : null;

  const janela = () => (janelaPrincipal && !janelaPrincipal.isDestroyed() ? janelaPrincipal : null);
  const caixa = (opts) => (janela() ? dialog.showMessageBox(janela(), opts) : dialog.showMessageBox(opts));
  const barra = (v) => { janela()?.setProgressBar(v); };

  ipcMain.removeHandler('updater:check');
  ipcMain.handle('updater:check', async () => {
    if (!app.isPackaged) return { status: 'dev' };
    if (motivo) return { status: 'error', message: `Atualização indisponível: ${motivo}.` };
    if (readyToInstall) return { status: 'ready' };
    if (busy) return { status: 'busy' };
    dismissed = false;
    return manualCheck();
  });

  if (!app.isPackaged) return;

  if (motivo) {
    log.error(`Atualizador desativado: ${motivo}.`);
    if (lerEstado().avisouSemAtualizador !== app.getVersion()) {
      salvarEstado({ avisouSemAtualizador: app.getVersion() });
      mostrarAvisos([`O atualizador automático não vai funcionar: ${motivo}.`]);
    }
    return;
  }

  autoUpdater.logger = {
    info: (...a) => log.info('[updater]', ...a),
    warn: (...a) => log.warn('[updater]', ...a),
    error: (...a) => log.error('[updater]', ...a),
    debug: () => {},
  };
  autoUpdater.autoDownload = false;

  const marcarInstalacao = () => {
    if (!versaoBaixada) return;
    salvarEstado({ instalando: { de: app.getVersion(), para: versaoBaixada, em: Date.now() } });
  };
  app.on('before-quit', () => { if (readyToInstall) marcarInstalacao(); });

  autoUpdater.on('update-available', async (info) => {
    falhasChecagem = 0;
    if (busy || readyToInstall) return;
    busy = true;
    const { response } = await caixa({
      type: 'info',
      buttons: ['Atualizar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1,
      title: 'Atualização disponível',
      message: `Nova versão ${info.version} disponível.`,
      detail: 'Deseja baixar e instalar agora?',
    });
    if (response === 0) {
      baixando = true;
      ultimoPct = -1;
      log.info(`Baixando atualização ${info.version}`);
      autoUpdater.downloadUpdate().catch((err) => {
        // o evento 'error' também dispara e avisa o usuário; aqui só garante o estado
        log.error('Erro ao baixar atualização:', err);
        busy = false;
      });
    } else {
      busy = false;
      dismissed = true;
    }
  });

  autoUpdater.on('update-not-available', () => { falhasChecagem = 0; });

  autoUpdater.on('download-progress', (p) => {
    barra(p.percent / 100);
    const pct = Math.floor(p.percent);
    if (pct % 25 === 0 && pct !== ultimoPct) { ultimoPct = pct; log.info(`Download da atualização: ${pct}%`); }
  });

  autoUpdater.on('update-downloaded', async (info) => {
    readyToInstall = true;
    baixando = false;
    busy = false;
    versaoBaixada = info.version;
    barra(-1);
    log.info(`Atualização ${info.version} baixada`);
    const { response } = await caixa({
      type: 'info',
      buttons: ['Reiniciar e instalar', 'Depois'],
      defaultId: 0,
      cancelId: 1,
      title: 'Atualização pronta',
      message: 'A atualização foi baixada.',
      detail: 'Reiniciar agora para instalar? Seus logins ficam salvos.',
    });
    if (response === 0) {
      marcarInstalacao();
      log.info('Reiniciando para instalar a atualização');
      autoUpdater.quitAndInstall(false, true);
    }
  });

  autoUpdater.on('error', async (err) => {
    log.error('Erro ao atualizar:', err);
    barra(-1);
    busy = false;
    if (baixando) {
      baixando = false;
      await caixa({
        type: 'error',
        buttons: ['OK'],
        title: 'Falha ao baixar a atualização',
        message: 'Não consegui baixar a atualização. O app continua funcionando na versão atual.',
        detail: `${err?.message || err}\n\nLog: ${ARQ_LOG}`,
      });
    }
  });

  const check = () => {
    if (busy || dismissed || readyToInstall || !janela()) return;
    autoUpdater.checkForUpdates().catch(async (err) => {
      falhasChecagem += 1;
      log.error(`Falha ao checar atualização (${falhasChecagem} seguidas):`, err);
      if (falhasChecagem >= FALHAS_PARA_AVISAR && !avisouFalhas) {
        avisouFalhas = true;
        await caixa({
          type: 'warning',
          buttons: ['OK'],
          title: 'Atualizações',
          message: 'Não estou conseguindo verificar atualizações.',
          detail: `Pode ser a internet ou o servidor de atualizações. O app continua funcionando.\n\nÚltimo erro: ${err?.message || err}\nLog: ${ARQ_LOG}`,
        });
      }
    });
  };

  setTimeout(check, PRIMEIRA_CHECAGEM_MS);
  setInterval(check, CHECK_INTERVAL_MS);
}

let janelaPrincipal = null;
let semJogo = null;

// Login com Discord/Google: o jogo abre uma janelinha (window.open). Ela precisa usar a mesma sessão da conta,
// para o login valer na tela que a abriu. Links comuns continuam indo para o navegador.
const origemDe = (url) => { try { return new URL(url).origin; } catch { return ''; } };

app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() !== 'webview') return;
  // O Google recusa login quando o navegador se identifica como Electron.
  const ua = contents.session.getUserAgent().replace(/ (Electron|pokemultidle)\/\S+/gi, '');
  contents.session.setUserAgent(ua);
  contents.setUserAgent(ua);

  contents.setWindowOpenHandler(({ url, disposition }) => {
    const doJogo = origemDe(contents.getURL()) === ORIGEM_JOGO;
    const janelinha = disposition === 'new-window' && (url === 'about:blank' || url.startsWith('https://'));
    // o voto SEMPRE abre numa janela do app, com a mesma sessão (login Google) da conta que clicou
    const voto = /^https:\/\/(www\.)?idlehub\.io\//i.test(url);
    if (voto) log.info('Voto: abrindo dentro do app');
    if (!voto && (!doJogo || !janelinha)) {
      abrirExterno(url);
      return { action: 'deny' };
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        parent: janelaPrincipal || undefined,
        width: 520,
        height: 720,
        autoHideMenuBar: true,
        webPreferences: { preload: undefined, nodeIntegration: false, contextIsolation: true, sandbox: true },
      },
    };
  });
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 600,
    minHeight: 400,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    title: `Pokemultidle ${app.getVersion()}`,
    backgroundColor: '#14161f',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      // sandbox: false é OBRIGATÓRIO aqui: com sandbox ligado o Electron não deixa a janela usar <webview>
      // (webviewTag), e o app inteiro depende dele. Não "reative" sem tirar o <webview> antes.
      // O que protege a interface: contextIsolation, nodeIntegration desligado no <webview> (ver will-attach-webview)
      // e a lista de origens permitidas.
      sandbox: false,
      webviewTag: true,
      backgroundThrottling: false,
    },
  });

  win.webContents.on('will-attach-webview', (e, webPreferences, params) => {
    let origem = '';
    try { origem = new URL(params.src).origin; } catch { }
    if (!ORIGENS_WEBVIEW.includes(origem)) {
      log.warn(`<webview> bloqueado (origem não permitida): ${params.src}`);
      e.preventDefault();
      return;
    }
    const preloadOk = origem === ORIGEM_JOGO && (ehPreloadDoJogo(webPreferences.preload) || ehPreloadDoJogo(webPreferences.preloadURL));
    if (!preloadOk) { delete webPreferences.preload; delete webPreferences.preloadURL; }
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
  });

  win.on('page-title-updated', (e) => e.preventDefault());
  janelaPrincipal = win;
  win.on('closed', () => { if (janelaPrincipal === win) janelaPrincipal = null; });

  win.webContents.once('did-finish-load', () => {
    salvarEstado({ iniciando: false, ultimaVersaoOk: app.getVersion() });
    log.info('Interface carregada');
  });

  win.webContents.on('did-fail-load', (_e, codigo, descricao, url, principal) => {
    if (!principal || codigo === -3) return;
    log.error(`Falha ao carregar a interface: ${descricao} (${codigo}) ${url}`);
    dialog.showErrorBox('Não foi possível carregar a interface', `${descricao} (${codigo})\n${url}\n\nLog: ${ARQ_LOG}`);
  });

  win.webContents.on('render-process-gone', async (_e, detalhes) => {
    log.error('A interface travou (render-process-gone):', detalhes);
    if (win.isDestroyed()) return;
    const { response } = await dialog.showMessageBox(win, {
      type: 'error',
      buttons: ['Recarregar', 'Fechar o app'],
      defaultId: 0,
      cancelId: 1,
      title: 'A interface parou de responder',
      message: 'A tela principal do app travou.',
      detail: `Motivo: ${detalhes.reason} (código ${detalhes.exitCode}).\nLog: ${ARQ_LOG}`,
    });
    if (response === 0 && !win.isDestroyed()) win.reload();
    else app.quit();
  });

  if (isDev) {
    win.loadURL('http://localhost:5173');
    if (ABRIR_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    abrirExterno(url);
    return { action: 'deny' };
  });

  const raizApp = isDev ? 'http://localhost:5173' : pathToFileURL(path.join(__dirname, '..', 'dist')).href;
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(raizApp)) return;
    e.preventDefault();
    abrirExterno(url);
  });
}

// Mesma identificação em tudo (webviews, janelinha de login, quadros e workers), definida antes de qualquer página abrir.
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|pokemultidle)\/\S+/gi, '');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// Também no modo ultra economia (janela oculta): sem o "throttling intensivo" (1 tick por minuto) dos timers escondidos
app.commandLine.appendSwitch('disable-features', 'IntensiveWakeUpThrottling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => semJogo?.restaurar());

app.whenReady().then(() => {
  require('./captura').setupCaptura({ app, log });
  processoFarm.encerrar(app.getPath('userData')); // antes dos jogos e dos miners
  processoMiners.iniciarBatida(app.getPath('userData')); // cancela o timer de 1 minuto
  const avisoMiners = processoMiners.avisoPendente(app.getPath('userData'), 'app');
  if (avisoMiners) { log.warn(avisoMiners); dialog.showMessageBox({ type: 'warning', title: 'Miners desligados', message: avisoMiners, buttons: ['OK'] }); }
  const gerentes = {};
  const avisos = verificarSaude();
  // Reset dos dados de uma conta: apaga cookies, login (localStorage/IndexedDB) e cache da partição dela.
  // A partição precisa ser a mesma usada no GameView.jsx.
  // Copia pelo processo principal: não depende de a janela do app estar com o foco (no modo Multi o clique é dentro do webview)
  ipcMain.removeHandler('clipboard:escrever');
  ipcMain.handle('clipboard:escrever', (_e, texto) => clipboard.writeText(String(texto)));

  ipcMain.removeHandler('conta:limpar-dados');
  ipcMain.handle('conta:limpar-dados', async (_e, slot) => {
    const n = Number(slot);
    if (!Number.isInteger(n) || n < 1) return { ok: false, erro: 'Conta inválida.' };
    try {
      const ses = session.fromPartition(`persist:pokemultidle-slot-${n}`);
      await ses.clearStorageData();
      await ses.clearCache();
      await ses.clearAuthCache();
      log.info(`Dados da conta ${n} resetados`);
      return { ok: true };
    } catch (err) {
      log.error(`Falha ao resetar os dados da conta ${n}:`, err);
      return { ok: false, erro: String((err && err.message) || err) };
    }
  });

  createWindow();
  setupAutoUpdate();
  const { totalDoApp } = setupMemoria({ app, ipcMain, obterJanela: () => janelaPrincipal });
  semJogo = require('./semJogo').setupSemJogo({ app, ipcMain, log, obterJanela: () => janelaPrincipal, abrirJanela: createWindow,
    obterMiners: () => Object.values(gerentes).flatMap((g) => g.ligados()), obterUso: totalDoApp,
    // só para o modo Node: os tokens passam pela memória do processo novo, para os comandos de pontos e resgate
    obterTokens: () => Object.fromEntries(['twitch', 'kick'].map((p) => [p, Object.fromEntries(cofre.lista(p).map((s) => [s, cofre.obter(p, s)]))])) });
  setupEconomia({
    app, ipcMain, log,
    iconPath: path.join(__dirname, '..', 'build', 'icon.png'),
    obterJanela: () => janelaPrincipal,
    obterUso: totalDoApp,
  });
  if (avisos.length) mostrarAvisos(avisos);

  const cofre = setupTokenVault({
    app, ipcMain, safeStorage, log,
    validar: { twitch: tokenValidoTwitch, kick: tokenValidoKick },
  });

  gerentes.twitch = setupTwitchPresence({
    app, ipcMain, shell,
    obterToken: (slot) => cofre.obter('twitch', slot),
    send: (canal, payload) => {
      if (janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send(canal, payload);
    },
  });

  gerentes.kick = setupKickPresence({
    app, ipcMain, shell,
    obterToken: (slot) => cofre.obter('kick', slot),
    send: (canal, payload) => {
      if (janelaPrincipal && !janelaPrincipal.isDestroyed()) janelaPrincipal.webContents.send(canal, payload);
    },
  });

  if (isDev && VER_DESEMPENHO) {
    setInterval(() => {
      const metricas = app.getAppMetrics();
      const porPid = new Map(metricas.map((m) => [m.pid, m]));

      console.table(webContents.getAllWebContents().map((wc) => {
        const m = porPid.get(wc.getOSProcessId());
        return {
          tipo: wc.getType(),
          url: wc.getURL().slice(0, 45),
          mb: m ? Math.round(m.memory.workingSetSize / 1024) : '?',
          cpu: m ? m.cpu.percentCPUUsage.toFixed(1) : '?',
        };
      }));

      const gpu = metricas.find((m) => m.type === 'GPU');
      console.log('GPU cpu%:', gpu?.cpu.percentCPUUsage.toFixed(1));
    }, 30000);
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) semJogo.restaurar();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
