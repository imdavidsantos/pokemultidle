// Miners soltos do app: a saída vai para um arquivo e o PID fica na pasta, para o outro modo assumir sem reiniciar.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const LOG_MAX = 10 * 1024 * 1024;
let userData = null, relogio = null, trocando = false;
const arq = (nome) => path.join(userData, nome);

function renovar(prazo, troca) {
  try {
    fs.writeFileSync(arq('miners-prazo.tmp'), JSON.stringify({ ate: Date.now() + prazo, troca }));
    fs.renameSync(arq('miners-prazo.tmp'), arq('miners-prazo.json'));
  } catch { /* arquivo em uso: a próxima batida grava */ }
}
// "sinal de vida" deste lado: sem renovação, os miners se encerram em 10 s
function iniciarBatida(pasta) {
  userData = pasta;
  if (relogio) return;
  renovar(10000, false);
  relogio = setInterval(() => renovar(10000, false), 2000);
  relogio.unref?.();
}
// troca de modo: os miners esperam 1 minuto pelo outro lado
function trocar() {
  trocando = true;
  clearInterval(relogio);
  renovar(60000, true);
}

function avisoPendente(pasta, lado) {
  try {
    const f = path.join(pasta, 'miners-desligados.json');
    const a = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (a.visto[lado]) return null;
    a.visto[lado] = true;
    fs.writeFileSync(f, JSON.stringify(a));
    const hora = new Date(a.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return `Os miners da Twitch e da Kick foram desligados às ${hora}: a troca de modo passou de 1 minuto.${lado === 'app' ? ' O app vai religar os que estavam ligados.' : ''}`;
  } catch { return null; }
}

// PID gravado pelo próprio Python; só vale se foi renovado há pouco (evita PID reaproveitado)
function pidVivo(dir) {
  try {
    const f = path.join(dir, 'vivo.pid');
    if (Date.now() - fs.statSync(f).mtimeMs > 15000) return 0;
    const pid = Number(fs.readFileSync(f, 'utf8'));
    process.kill(pid, 0);
    return pid;
  } catch { return 0; }
}

// lê o que o miner escreve; ao assumir um miner aberto, relê desde o começo (antigo = true)
function acompanhar(dir, filho, aoLinha, aoFim) {
  const log = path.join(dir, 'saida.log');
  let pos = 0, resto = '', codigo, fim = false;
  const nasceu = Date.now();
  let falhas = 0;
  const ler = (antigo) => {
    let fd;
    try {
      fd = fs.openSync(log, 'r');
      const tam = fs.fstatSync(fd).size;
      if (tam < pos) pos = 0;
      const b = Buffer.alloc(tam - pos);
      pos += fs.readSync(fd, b, 0, b.length, pos);
      const partes = (resto + b.toString('utf8')).split(/\r?\n/);
      resto = partes.pop();
      partes.forEach((l) => aoLinha(l, antigo));
      if (pos > LOG_MAX) { fs.truncateSync(log); pos = 0; }
    } catch { /* ainda não existe */ } finally { if (fd !== undefined) fs.closeSync(fd); }
  };
  filho?.on('exit', (c) => { codigo = c; });
  filho?.on('error', (e) => { codigo = e.message; });
  if (!filho) ler(true);
  const timer = setInterval(() => {
    ler(false);
    if (pidVivo(dir)) { falhas = 0; return; }
    if (++falhas < 5) return; // uma leitura ruim não quer dizer que o miner morreu
    // recém-aberto e ainda sem PID: espera (se o "filho" já saiu com erro, não espera)
    if (filho && Date.now() - nasceu < 20000 && (codigo === undefined || codigo === 0)) return;
    parar();
    aoFim(codigo);
  }, 700);
  const parar = () => { fim = true; clearInterval(timer); };
  return {
    matar(sincrono = false) {
      if (fim) return;
      parar();
      const pid = pidVivo(dir) || filho?.pid;
      fs.rmSync(path.join(dir, 'vivo.pid'), { force: true });
      if (!pid) return;
      try {
        if (process.platform !== 'win32') process.kill(pid, 'SIGTERM');
        else {
          const args = ['/pid', String(pid), '/T', '/F'];
          if (sincrono) spawnSync('taskkill', args, { windowsHide: true });
          else spawn('taskkill', args, { windowsHide: true }).on('error', () => {});
        }
      } catch { /* já terminou */ }
    },
  };
}

// no Windows usa o pythonw: um processo solto com python.exe pode abrir janela de terminal
function semJanela(python) {
  if (process.platform !== 'win32') return python;
  const nome = python.cmd.replace(/py(thon)?(\.exe)?$/i, (_m, on, exe) => `py${on ? 'thon' : ''}w${exe || ''}`);
  if (path.isAbsolute(nome) && !fs.existsSync(nome)) return python;
  return { ...python, cmd: nome };
}

function abrir({ dir, python, args, env, aoLinha, aoFim }) {
  fs.rmSync(path.join(dir, 'vivo.pid'), { force: true });
  const log = path.join(dir, 'saida.log');
  fs.writeFileSync(log, '');
  const fd = fs.openSync(log, 'a');
  const py = semJanela(python);
  const filho = spawn(py.cmd, [...py.args, '-u', ...args], {
    cwd: dir, detached: true, windowsHide: true, stdio: ['ignore', fd, fd],
    env: { ...env, PM_PRAZO: arq('miners-prazo.json'), PM_AVISO: arq('miners-desligados.json') },
  });
  fs.closeSync(fd);
  filho.unref();
  return acompanhar(dir, filho, aoLinha, aoFim);
}

// miner que já estava aberto pelo outro modo (null se não há)
const assumir = ({ dir, aoLinha, aoFim }) => (pidVivo(dir) ? acompanhar(dir, null, aoLinha, aoFim) : null);

module.exports = { iniciarBatida, trocar, trocando: () => trocando, avisoPendente, abrir, assumir };
