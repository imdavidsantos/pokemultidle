const { contextBridge, ipcRenderer } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

// Caminho do preload que será injetado em cada <webview> (controle de volume)
contextBridge.exposeInMainWorld('pokemultidle', {
  webviewPreload: pathToFileURL(path.join(__dirname, 'webview-preload.js')).href,
  copiarTexto: (texto) => ipcRenderer.invoke('clipboard:escrever', texto),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  limparDados: (slot) => ipcRenderer.invoke('conta:limpar-dados', slot),   // reset da sessão de uma conta
  memoriaWebview: (webContentsId) => ipcRenderer.invoke('memoria:webview', webContentsId),   // { ok, mb, cpu } do processo de um jogo
  memoriaTotal: () => ipcRenderer.invoke('memoria:total'),                                   // { ok, mb, cpu, processos } do app inteiro
});

// Modo ultra economia: o processo principal esconde a janela (ícone na bandeja) e avisa quando é para voltar
contextBridge.exposeInMainWorld('farm', {
  preparar: () => ipcRenderer.invoke('farm:preparar'),
  conectar: () => ipcRenderer.invoke('farm:conectar'),
  status: () => ipcRenderer.invoke('farm:status'),
  detalhes: (slot) => ipcRenderer.invoke('farm:detalhes', slot),
  historico: (slot, pagina, tipo) => ipcRenderer.invoke('farm:historico', slot, pagina, tipo),
  parar: () => ipcRenderer.invoke('farm:parar'),
  esconder: () => ipcRenderer.invoke('farm:esconder'),
  fecharApp: () => ipcRenderer.invoke('farm:fechar-app'),
});

contextBridge.exposeInMainWorld('economia', {
  ultra: (ligar) => ipcRenderer.invoke('economia:ultra', !!ligar),
  aoSair: (cb) => {
    const f = () => cb();
    ipcRenderer.on('economia:sair', f);
    return () => ipcRenderer.removeListener('economia:sair', f);
  },
});

// Twitch Presence
contextBridge.exposeInMainWorld('twitch', {
  checar: () => ipcRenderer.invoke('twitch:checar'),
  instalar: () => ipcRenderer.invoke('twitch:instalar'),
  iniciar: (slot, cfg) => ipcRenderer.invoke('twitch:iniciar', slot, cfg),
  parar: (slot) => ipcRenderer.invoke('twitch:parar', slot),
  pararTodas: () => ipcRenderer.invoke('twitch:parar-todas'),
  status: () => ipcRenderer.invoke('twitch:status'),
  // pontos/recompensas/resgatar recebem o número da conta (slot): o token vem do cofre no processo principal
  pontos: (slot, slugs) => ipcRenderer.invoke('twitch:pontos', slot, slugs),
  recompensas: (slot, slug) => ipcRenderer.invoke('twitch:recompensas', slot, slug),
  resgatar: (slot, slug, id, texto, canalId, custo, titulo) => ipcRenderer.invoke('twitch:resgatar', slot, slug, id, texto, canalId, custo, titulo),
  aoMudar: (cb) => {
    const f = (_e, dados) => cb(dados);
    ipcRenderer.on('twitch:evento', f);
    return () => ipcRenderer.removeListener('twitch:evento', f);
  },
});

// Kick Presence
contextBridge.exposeInMainWorld('kick', {
  checar: () => ipcRenderer.invoke('kick:checar'),
  instalar: () => ipcRenderer.invoke('kick:instalar'),
  iniciar: (slot, cfg) => ipcRenderer.invoke('kick:iniciar', slot, cfg),
  parar: (slot) => ipcRenderer.invoke('kick:parar', slot),
  pararTodas: () => ipcRenderer.invoke('kick:parar-todas'),
  status: () => ipcRenderer.invoke('kick:status'),
  pontos: (slot, slugs) => ipcRenderer.invoke('kick:pontos', slot, slugs),
  recompensas: (slot, slug) => ipcRenderer.invoke('kick:recompensas', slot, slug),
  resgatar: (slot, slug, id, texto) => ipcRenderer.invoke('kick:resgatar', slot, slug, id, texto),
  aoMudar: (cb) => {
    const f = (_e, dados) => cb(dados);
    ipcRenderer.on('kick:evento', f);
    return () => ipcRenderer.removeListener('kick:evento', f);
  },
});

// Cofre de tokens (Twitch/Kick). Só dá para guardar, remover e saber QUAIS contas têm token:
// o valor do token nunca volta para a interface.
contextBridge.exposeInMainWorld('tokens', {
  estado: () => ipcRenderer.invoke('token:estado'),                              // { persistente }
  lista: (plataforma) => ipcRenderer.invoke('token:lista', plataforma),          // ['1', '3']
  salvar: (plataforma, slot, valor) => ipcRenderer.invoke('token:salvar', plataforma, slot, valor),
  remover: (plataforma, slot) => ipcRenderer.invoke('token:remover', plataforma, slot),
});
