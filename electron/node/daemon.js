// Modo "App fechado": roda só como Node (sem janela nem Chromium). Mantém as contas conectadas (farm.js) e os miners.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const dados = JSON.parse(process.env.PM_NODE || 'null');
delete process.env.PM_NODE; // antes de qualquer processo filho: tem tokens
delete process.env.PM_EXE;
delete process.env.ELECTRON_RUN_AS_NODE;
if (!dados) { console.error('Abra o modo App fechado pelo Pokemultidle.'); process.exit(1); }

const { caminhos, pai, lote = [], miners = [] } = dados;
if (caminhos.resources) process.resourcesPath = caminhos.resources; // onde miner.js procura a pasta mods/
const arq = (nome) => path.join(caminhos.userData, nome);
const F = { estado: arq('app-fechado.json'), parar: arq('app-fechado.parar'), log: arq('app-fechado.log'), status: arq('app-fechado.txt'), dica: arq('app-fechado.dica') };
const log = (texto) => { try { fs.appendFileSync(F.log, `${new Date().toISOString()} ${texto}\n`); } catch { /* sem acesso */ } };
try { fs.writeFileSync(F.log, ''); } catch { /* sem acesso */ }

const { criarConta, textoBandeja } = require('../farm');
const twitch = require('../presence/twitch');
const kick = require('../presence/kick');

// o que os miners pedem do Electron, na versão Node
const app = {
  getPath: (nome) => (nome === 'exe' ? caminhos.exe : caminhos.userData),
  getAppPath: () => caminhos.app,
  on: () => {},
};
const avisos = new Map(); // "twitch 1" -> mensagem de erro ou código de login
const enviar = (canal, ev) => {
  const nome = `${canal.split(':')[0]} ${ev.slot}`;
  if (ev.tipo !== 'estado') return;
  if (ev.codigo) avisos.set(nome, `digite o código ${ev.codigo} em twitch.tv/activate`);
  else if (ev.mensagem) { avisos.set(nome, ev.mensagem); log(`${nome}: ${ev.mensagem}`); }
  else avisos.delete(nome);
};
const shell = { openExternal: async () => {} }; // o código de login aparece na tela
let gerentes = {};
const contas = lote.map((c) => criarConta({ ...c, comSniper: false, avisar: () => {} }));
let conectado = false;
let saindo = false;
let tiques = 0;

const rodando = () => Object.entries(gerentes).flatMap(([plataforma, g]) => Object.keys(g.status()).map((slot) => ({ plataforma, slot })));
// para o app religar depois (inclui os que ainda estão iniciando); o token fica de fora do arquivo
const pendentes = new Set(miners);
const semToken = ({ plataforma, slot, cfg: { token, ...cfg } }) => ({ plataforma, slot: String(slot), cfg });
const paraReligar = () => {
  const ligados = rodando();
  return miners.filter((m) => !conectado || pendentes.has(m)
    || ligados.some((x) => x.plataforma === m.plataforma && x.slot === String(m.slot))).map(semToken);
};

function gravar(ativo, lista = paraReligar()) {
  try { fs.writeFileSync(F.estado, JSON.stringify({ ativo, pid: process.pid, em: Date.now(), miners: lista })); } catch (e) { log(e.message); }
}

function sair() {
  if (saindo) return;
  saindo = true;
  const lista = paraReligar();
  contas.forEach((c) => c.parar());
  Object.values(gerentes).forEach((g) => g.pararTodas(true));
  gravar(false, lista);
  try { fs.rmSync(F.parar, { force: true }); } catch { /* sem acesso */ }
  process.exit(0);
}

function ligar() {
  conectado = true;
  contas.forEach((c) => c.conectar());
  gerentes = {
    twitch: twitch.criarGerenciador({ app, shell, enviar }),
    kick: kick.criarGerenciador({ app, shell, enviar }),
  };
  for (const m of miners) {
    gerentes[m.plataforma].iniciar(m.slot, m.cfg)
      .catch((e) => log(`${m.plataforma} ${m.slot}: ${e.message}`))
      .finally(() => pendentes.delete(m));
  }
}

const num = (v) => (v == null ? '-' : Number(v).toLocaleString('pt-BR'));
function desenhar() {
  const linhas = ['Pokemultidle', 'Fechar esta janela não para o farm. Para voltar ou parar, use o ícone na bandeja do windows', ''];
  for (const { status: s } of contas) {
    linhas.push(`${s.nome || s.slot}: ${s.estado} | ${s.hunt || 'sem hunt'} | XP/h ${num(s.xpH)} | Pokebolas ${num(s.pokebolas)} | Kills ${num(s.abates)} | Capturas ${num(s.capturas)}`);
    if (s.aviso) linhas.push(`  ${s.aviso}`);
  }
  linhas.push('', `Miners: ${rodando().map((m) => `${m.plataforma} ${m.slot}`).join(', ') || 'nenhum'}`);
  for (const [nome, msg] of avisos) linhas.push(`  ${nome}: ${msg}`);
  linhas.push(`Memória deste processo: ${Math.round(process.memoryUsage().rss / 1048576)} MB (sem contar o Python dos miners)`);
  try { fs.writeFileSync(F.status, linhas.join('\n')); } catch (e) { log(e.message); }
}

// o Node não tem bandeja: um PowerShell escondido mostra o ícone e o menu
function criarBandeja() {
  if (process.platform !== 'win32') return;
  const env = {
    ...process.env,
    PM_PID: String(process.pid),
    PM_PARAR: F.parar,
    PM_STATUS: F.status,
    PM_DICA: F.dica,
    PM_ICONE: path.join(__dirname, '..', 'icone.png'),
    PM_APP: caminhos.exe,
    PM_APP_PASTA: path.basename(caminhos.exe).toLowerCase() === 'electron.exe' ? caminhos.app : '',
  };
  const args = ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'bandeja.ps1')];
  const bandeja = spawn('powershell.exe', args, { env, stdio: 'ignore', windowsHide: true });
  bandeja.on('error', (e) => log(`bandeja: ${e.message}`));
  bandeja.on('exit', (codigo) => { if (codigo && !saindo) log(`bandeja fechou com código ${codigo}; abra o app para voltar`); });
}

process.on('uncaughtException', (e) => log(e.stack || e.message));
process.on('unhandledRejection', (e) => log(String(e?.stack || e)));
for (const sinal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sinal, sair); // SIGHUP = fechar a janela

gravar(true, []);
try { fs.writeFileSync(F.dica, '⚡Pokemultidle'); } catch { /* sem acesso */ }
try { fs.writeFileSync(F.status, 'Esperando o app fechar...'); } catch { /* sem acesso */ }
criarBandeja();
setInterval(() => {
  if (fs.existsSync(F.parar)) return sair();
  // só conecta depois que o Electron saiu, para não haver duas sessões da mesma conta nem dois miners
  if (!conectado) {
    try { process.kill(pai, 0); return gravar(true, []); } catch { ligar(); }
  }
  gravar(true);
  try { fs.writeFileSync(F.dica, textoBandeja(contas.map((c) => c.status), { mb: Math.round(process.memoryUsage().rss / 1048576) })); } catch { /* sem acesso */ }
  if (tiques++ % 5 === 0) desenhar();
}, 1000);
