// "Gasto mínimo": o app fecha e fica um processo sem janela, só com o ícone na bandeja.
// Ele farma, joga Pokébola e reabastece. Sem sniper, RMT, venda, Twitch ou Kick.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const FLAG = '--gasto-minimo';
const arquivos = (pasta) => ({ estado: path.join(pasta, 'farm-minimo.json'), parar: path.join(pasta, 'farm-minimo.parar') });
const ler = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const vivo = (e) => !!e?.ativo && Date.now() - e.em < 20000;

// As sessões (com o token) vão pela memória do novo processo (variável de ambiente): nada é gravado em disco.
function iniciar(app, lote) {
  return new Promise((ok, falha) => {
    const env = { ...process.env, PM_GASTO: JSON.stringify({ pasta: app.getPath('userData'), lote, pai: process.pid }) };
    delete env.ELECTRON_RUN_AS_NODE;
    const args = app.isPackaged ? [FLAG] : [app.getAppPath(), FLAG];
    const filho = spawn(process.execPath, args, { detached: true, stdio: 'ignore', env });
    filho.once('error', falha);
    filho.once('spawn', () => { filho.unref(); ok(); });
  });
}

// Chamado ao abrir o app, ANTES de criar os jogos: para o processo e devolve o resumo do que ele fez.
function encerrar(pasta) {
  const f = arquivos(pasta);
  let estado = ler(f.estado);
  if (!estado) return null;
  if (vivo(estado)) {
    fs.writeFileSync(f.parar, '1');
    for (let i = 0; i < 30 && estado?.ativo; i++) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
      estado = ler(f.estado) || estado;
    }
  }
  fs.rmSync(f.estado, { force: true });
  return estado;
}

function rodar() {
  const { app, Tray, Menu, nativeImage } = require('electron');
  const { criarConta, textoBandeja } = require('./farm');
  const { pasta, lote, pai } = JSON.parse(process.env.PM_GASTO || '{}');
  delete process.env.PM_GASTO;
  if (!lote?.length) { app.quit(); return; }
  app.setPath('userData', path.join(pasta, 'gasto-minimo'));
  app.disableHardwareAcceleration();

  app.whenReady().then(() => {
    const f = arquivos(pasta);
    const inicio = Date.now();
    fs.rmSync(f.parar, { force: true });
    const contas = lote.map((c) => criarConta({ ...c, comSniper: false, avisar: () => {} }));
    const gravar = (ativo) => {
      const dados = contas.map(({ status: s }) => ({ slot: s.slot, hunt: s.hunt, abates: s.abates, capturas: s.capturas, pokebolas: s.pokebolas, pocoes: s.pocoes, compras: s.compras, aviso: s.aviso }));
      try { fs.writeFileSync(f.estado, JSON.stringify({ ativo, inicio, em: Date.now(), contas: dados })); } catch { }
    };
    const fechar = (reabrir) => {
      contas.forEach((c) => c.parar());
      gravar(false);
      fs.rmSync(f.parar, { force: true });
      if (reabrir) app.relaunch({ args: process.argv.slice(1).filter((a) => a !== FLAG) });
      app.exit(0);
    };

    const tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 16, height: 16 }));
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir o Pokemultidle', click: () => fechar(true) },
      { label: 'Parar o farm e sair', click: () => fechar(false) },
    ]));
    tray.on('double-click', () => fechar(true));

    let conectado = false;
    let tiques = 0;
    gravar(true);
    tray.setToolTip('Gasto mínimo: iniciando');
    setInterval(() => {
      if (fs.existsSync(f.parar)) return fechar(false);
      // só conecta depois que o app fechou, para não haver duas sessões da mesma conta
      if (!conectado) {
        try { process.kill(pai, 0); } catch { conectado = true; contas.forEach((c) => c.conectar()); }
      }
      if (conectado) tray.setToolTip(textoBandeja(contas.map((c) => c.status)));
      if (++tiques % 5 === 0) gravar(true);
    }, 1000);
  });
}

module.exports = { iniciar, encerrar, rodar, FLAG };
