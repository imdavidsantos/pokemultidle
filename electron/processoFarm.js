// "App fechado": o app encerra por completo e um processo só de Node (electron/node/daemon.js),
// sem janela (ícone na bandeja), mantém as contas conectadas e os miners da Twitch e da Kick.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const NODE_MINIMO = 22; // primeira versão com WebSocket nativo estável
// o Node não lê dentro do app.asar: estes arquivos são copiados para <userData>/node-farm
const ARQUIVOS = ['node/daemon.js', 'farm.js', 'presence/miner.js', 'presence/twitch.js', 'presence/kick.js', 'presence/kick_multi.py', 'presence/processo.js', 'presence/temporizador.py', 'presence/twitch.py', 'node/bandeja.ps1', 'node/PokeIdleNode.exe', 'node/comandos.js', 'node/console.ps1'];

const arquivos = (pasta) => ({
  estado: path.join(pasta, 'app-fechado.json'),
  parar: path.join(pasta, 'app-fechado.parar'),
  log: path.join(pasta, 'app-fechado.log'),
});
const ler = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function nodeDisponivel() {
  const r = spawnSync('node', ['-v'], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  return Number(/^v(\d+)/.exec(r.stdout || '')?.[1] || 0) >= NODE_MINIMO;
}

function copiarArquivos(destino) {
  for (const nome of ARQUIVOS) {
    const alvo = path.join(destino, nome);
    // sem o .exe compilado, o daemon usa o bandeja.ps1
    if (nome === 'node/PokeIdleNode.exe' && !fs.existsSync(path.join(__dirname, nome))) continue;
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.writeFileSync(alvo, fs.readFileSync(path.join(__dirname, nome)));
  }
  fs.writeFileSync(path.join(destino, 'icone.png'), fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.png')));
}

// Só resolve ok depois que o processo do Node confirma que subiu; até lá o app não pode fechar.
// Os tokens vão por variável de ambiente (memória): não são gravados em disco aqui.
async function iniciar(app, dados) {
  const pasta = app.getPath('userData');
  const f = arquivos(pasta);
  const destino = path.join(pasta, 'node-farm');
  try {
    copiarArquivos(destino);
    fs.rmSync(f.estado, { force: true });
    fs.rmSync(f.parar, { force: true });
  } catch (err) { return { ok: false, erro: `Não consegui preparar o modo Node: ${err.message}` }; }

  const env = {
    ...process.env,
    PM_NODE: JSON.stringify({
      ...dados,
      pai: process.pid,
      caminhos: { userData: pasta, exe: app.getPath('exe'), app: app.getAppPath(), resources: process.resourcesPath },
    }),
  };
  // como o PokeBot: sem Node instalado, o próprio executável do app faz o papel dele (sem abrir o Chromium)
  const temNode = nodeDisponivel();
  env.PM_EXE = temNode ? 'node' : process.execPath;
  if (temNode) delete env.ELECTRON_RUN_AS_NODE;
  else env.ELECTRON_RUN_AS_NODE = '1';
  const script = path.join(destino, 'node', 'daemon.js');
  const opcoes = { env, cwd: destino, stdio: 'ignore' };
  // "detached" não abre terminal; no Windows o daemon cria o ícone na bandeja
  const filho = spawn(env.PM_EXE, ['--max-old-space-size=192', script], { ...opcoes, detached: true, windowsHide: true });
  let falha = '';
  filho.once('error', (e) => { falha = e.message; });
  filho.unref();

  for (let i = 0; i < 50 && !falha; i++) {
    if (ler(f.estado)?.ativo) return { ok: true };
    await new Promise((r) => setTimeout(r, 200));
  }
  try { fs.writeFileSync(f.parar, 'abortar'); } catch { /* sem acesso */ } // se ele subir atrasado, sai sozinho
  return { ok: false, erro: `O processo do Node não abriu. ${falha || `Veja ${f.log}`}` };
}

// Chamado ao abrir o app, antes de criar os jogos e os miners: pede para o processo parar e espera.
// Os miners não param: o app assume os que estão rodando.
function encerrar(pasta) {
  const f = arquivos(pasta);
  let estado = ler(f.estado);
  if (!estado) return;
  if (estado.ativo && Date.now() - estado.em < 20000) {
    fs.writeFileSync(f.parar, 'troca');
    for (let i = 0; i < 50 && estado?.ativo; i++) {
      dormir(200);
      estado = ler(f.estado) || estado;
    }
    if (estado.ativo) { try { process.kill(estado.pid); } catch { /* já saiu */ } }
  }
  fs.rmSync(f.estado, { force: true });
  fs.rmSync(f.parar, { force: true });
}

module.exports = { iniciar, encerrar };
