// Lê a sessão das contas abertas (modos Contas e Multi) e passa para o processo do "Gasto mínimo".
const { session, webContents } = require('electron');

// Multi: não depende de onde o jogo guarda o login. Em cada quadro, derruba a conexão uma vez
// e captura o "hello" que o próprio jogo envia ao reconectar.
const CAPTURAR_MULTI = `(async () => {
  const quadros = [...document.querySelectorAll('section.mt-vaga')].filter((s) => s.querySelector('iframe'));
  return Promise.all(quadros.map((s) => new Promise((ok) => {
    const n = parseInt(s.querySelector('.mt-nome .mt-num')?.textContent, 10);
    const w = s.querySelector('iframe').contentWindow;
    const proto = w.WebSocket.prototype, original = proto.send;
    let derrubado = null;
    const fim = (r) => { proto.send = original; clearTimeout(limite); ok({ n, ...r }); };
    const limite = setTimeout(() => fim({}), 45000);
    proto.send = function (dados) {
      original.call(this, dados);
      let m; try { m = JSON.parse(dados); } catch { return; }
      if (m.t === 'hello' && m.token) fim({ sessao: { nick: m.nick, token: m.token }, dispositivo: m.dispositivo });
      else if (!derrubado) { derrubado = this; this.close(4000); }
    };
  })));
})()`;

function setupGastoMinimo({ app, ipcMain, obterJanela, log }) {
  ipcMain.handle('farm:minimo', async (e, restock = {}) => {
    if (e.sender !== obterJanela()?.webContents) return { ok: false };
    const contas = [], falhas = [];
    const telas = webContents.getAllWebContents().filter((w) => !w.isDestroyed() && w.getType() === 'webview');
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
      if (!contas.length) return { ok: false, erro: 'Nenhuma conta logada.' };
      await require('./farmMinimo').iniciar(app, contas);
    } catch (err) {
      log.warn('gasto mínimo:', err.message);
      return { ok: false, erro: 'Não consegui iniciar o Gasto mínimo.' };
    }
    app.quit();
    return { ok: true };
  });
}

module.exports = { setupGastoMinimo };
