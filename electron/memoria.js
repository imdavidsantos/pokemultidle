// Mede o consumo (memória e CPU) de cada jogo (<webview>): o processo Chromium de cada conta.
// A interface usa isso na "recarga automática" (recarrega a conta cujo jogo passou do limite de memória),
// no indicador de RAM/CPU de cada conta e no consumo geral do app (todos os processos) ao lado do nome. Só a janela principal pode perguntar, e só sobre webviews que ela mesma hospeda.
const os = require('os');
const { webContents } = require('electron');

const VALIDADE_MS = 2000;   // várias contas perguntando juntas dividem a mesma leitura (a CPU é "desde a última leitura")

function setupMemoria({ app, ipcMain, obterJanela }) {
  let leitura = { em: 0, lista: [], porPid: new Map() };
  const metricas = () => {
    const agora = Date.now();
    if (agora - leitura.em > VALIDADE_MS) {
      const lista = app.getAppMetrics();
      leitura = { em: agora, lista, porPid: new Map(lista.map((m) => [m.pid, m])) };
    }
    return leitura;
  };
  const nucleos = Math.max(1, os.cpus().length);
  // percentCPUUsage é "% de um núcleo" (passa de 100 com vários núcleos): divide pelos núcleos para ficar como no Gerenciador de Tarefas
  const cpuDoPc = (m) => Math.round(((m.cpu?.percentCPUUsage || 0) / nucleos) * 10) / 10;
  const memoriaMb = (m) => Math.round(((m.memory?.privateBytes || m.memory?.workingSetSize || 0) / 1024));   // KB -> MB
  const daJanela = (e) => {
    const janela = obterJanela();
    return !!janela && !janela.isDestroyed() && e.sender === janela.webContents ? janela : null;
  };

  ipcMain.removeHandler('memoria:webview');
  ipcMain.handle('memoria:webview', (e, id) => {
    const janela = daJanela(e);
    if (!janela) return { ok: false };
    const wc = webContents.fromId(Number(id));
    if (!wc || wc.isDestroyed() || wc.getType() !== 'webview' || wc.hostWebContents !== janela.webContents) return { ok: false };
    const m = metricas().porPid.get(wc.getOSProcessId());
    if (!m || !m.memory) return { ok: false };
    return { ok: true, mb: memoriaMb(m), cpu: cpuDoPc(m) };   // privateBytes não conta bibliotecas compartilhadas
  });

  // Consumo do app inteiro: soma de todos os processos do Electron (janela, os jogos, GPU, utilitários).
  // Os Python dos mineradores Twitch/Kick são processos filhos e não entram nessa conta.
  ipcMain.removeHandler('memoria:total');
  ipcMain.handle('memoria:total', (e) => {
    if (!daJanela(e)) return { ok: false };
    const { lista } = metricas();
    if (!lista.length) return { ok: false };
    const mb = lista.reduce((t, m) => t + memoriaMb(m), 0);
    const cpu = Math.round(lista.reduce((t, m) => t + cpuDoPc(m), 0) * 10) / 10;
    return { ok: true, mb, cpu, processos: lista.length };
  });
}

module.exports = { setupMemoria };
