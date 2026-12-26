import { useSyncExternalStore } from 'react';
import { ITENS_MERCADO } from './itensMercado';
import { createStore } from '../../shared/createStore';
import { migrarDados } from '../../shared/storage';

export const DEV = false;

// "Quantidade infinita": um número enorme (Infinity vira null no JSON, então não serve).
// Assim o limite `comprados >= maxQtd` nunca é atingido, sem mexer na lógica de compra.
export const INFINITO = 1e9;
export const RESTAURAR_SNIPER_ATIVO = true;

const CHAVE = 'pokemultidle-sniper-v1';
// Formato salvo: { v: VERSAO, dados: { contas } }. Ao mudar o formato das regras, suba VERSAO e crie o passo em MIGRACOES
// (versão antiga -> nova). O que foi salvo antes do versionamento (sem `v`, só { contas }) conta como versão 0.
const VERSAO = 1;
const MIGRACOES = {
  0: (dados) => dados,
};
const MAX_LOGS = 60;

const LOGS_IGNORADOS = new Set(['REFORCO', 'DISPARADO']);

export const configPadrao = () => ({
  enabled: false,
  dryRun: DEV,
  rules: [],
  global: { shiny: null, p5: null, nota: null },
});

const VAZIA = configPadrao();
const SEM_LOGS = [];
const SEM_STATUS = {};

function carregar() {
  let bruto;
  try {
    const migrado = migrarDados(JSON.parse(localStorage.getItem(CHAVE) || '{}'), { versao: VERSAO, migrar: MIGRACOES });
    if (migrado.futuro) throw new Error(`salvo por uma versão mais nova do app (v${migrado.v})`);
    bruto = migrado.dados;
  } catch (err) {
    console.error('[sniper] configuração salva não pôde ser lida; cópia mantida em', `${CHAVE}.bak`, err);
    try { localStorage.setItem(`${CHAVE}.bak`, localStorage.getItem(CHAVE) || ''); } catch { }
    return {};
  }
  const contas = {};
  for (const [slot, cfg] of Object.entries((bruto && bruto.contas) || {})) {
    contas[slot] = { ...configPadrao(), ...cfg, enabled: false, dryRun: DEV ? cfg.dryRun !== false : false };
    // só o "ligado" depende de RESTAURAR_SNIPER_ATIVO: se algo falhar aqui, a conta volta desligada,
    // mas as regras NUNCA se perdem (e o erro aparece no console).
    try {
      contas[slot].enabled = RESTAURAR_SNIPER_ATIVO === true && cfg.enabled === true;
    } catch (err) {
      console.error('[sniper] não consegui restaurar o "ligado" da conta', slot, err);
    }
  }
  return contas;
}

let contas = carregar();
let logs = {};
let status = {};

const { subscribe: assinar, emit: avisar } = createStore();
let fezBackup = false;
const persistir = () => {
  try {
    if (!fezBackup) {
      fezBackup = true;
      const atual = localStorage.getItem(CHAVE);
      if (atual) localStorage.setItem(`${CHAVE}.bak`, atual);
    }
    localStorage.setItem(CHAVE, JSON.stringify({ v: VERSAO, dados: { contas } }));
  } catch { }
};

const CHAVE_ITENS = 'pokemultidle-sniper-itens-v1';
const ESTATICOS = new Set(ITENS_MERCADO.map((i) => i.id));

function carregarItens() {
  try {
    const arr = JSON.parse(localStorage.getItem(CHAVE_ITENS) || '[]');
    return Object.fromEntries(arr.map((i) => [i.id, i]));
  } catch {
    return {};
  }
}
let aprendidos = carregarItens();

function montarCatalogo() {
  const mapa = new Map();
  for (const i of ITENS_MERCADO) mapa.set(i.id, { ...i, neg: true });
  for (const i of Object.values(aprendidos)) {
    const base = mapa.get(i.id);
    mapa.set(i.id, { id: i.id, name: i.name, cat: base ? base.cat : (i.cat || 'Outros'), neg: !!(i.neg || base) });
  }
  return [...mapa.values()].sort((a, b) => (Number(b.neg) - Number(a.neg)) || a.name.localeCompare(b.name));
}
let catalogoLista = montarCatalogo();

function persistirItens() {
  const novos = Object.values(aprendidos).filter((i) => i.neg && !ESTATICOS.has(i.id));
  try { localStorage.setItem(CHAVE_ITENS, JSON.stringify(novos)); } catch { }
}

const CHAVE_ICONES = 'pokemultidle-sniper-icones-v1';
function carregarIcones() {
  try { return JSON.parse(localStorage.getItem(CHAVE_ICONES) || '{}') || {}; } catch { return {}; }
}
let icones = carregarIcones();

export function registrarIcones(lista) {
  let mudou = false;
  const novo = { ...icones };
  for (const it of lista || []) {
    const id = it && it.id != null ? String(it.id) : '';
    if (id && typeof it.icone === 'string' && it.icone && novo[id] !== it.icone) { novo[id] = it.icone; mudou = true; }
  }
  if (!mudou) return;
  icones = novo;
  try { localStorage.setItem(CHAVE_ICONES, JSON.stringify(icones)); } catch { }
  avisar();
}

export const useSniperConfig = (slot) => useSyncExternalStore(assinar, () => contas[slot] ?? VAZIA);
export const useSniperLogs = (slot) => useSyncExternalStore(assinar, () => logs[slot] ?? SEM_LOGS);
export const useCatalogoItens = () => useSyncExternalStore(assinar, () => catalogoLista, () => catalogoLista);
export const useIconeItem = (id) => useSyncExternalStore(assinar, () => (id != null ? icones[String(id)] ?? null : null), () => null);
export const useSniperStatus = (slot) => useSyncExternalStore(assinar, () => status[slot] ?? SEM_STATUS);

export function salvarConfig(slot, cfg) {
  contas = { ...contas, [slot]: cfg };
  persistir();
  avisar();
}

export function adicionarRegra(slot, regra) {
  const cfg = contas[slot] ?? configPadrao();
  const nova = { id: `r${Date.now()}`, active: true, tipo: 'item', alvoNome: '', maxOuro: 0, maxGemas: 0, maxQtd: 1, infinito: false, comprados: 0, ...regra };
  salvarConfig(slot, { ...cfg, rules: [...cfg.rules, nova] });
  return nova;
}

export function desligarTudo() {
  contas = Object.fromEntries(Object.entries(contas).map(([s, c]) => [s, { ...c, enabled: false }]));
  persistir();
  avisar();
}

export function limparLogs(slot) {
  logs = { ...logs, [slot]: [] };
  avisar();
}

function somarComprados(slot, chave, qtd) {
  const cfg = contas[slot];
  if (!cfg) return;
  if (chave.startsWith('g:')) {
    const k = chave.slice(2);
    if (!cfg.global[k]) return;
    salvarConfig(slot, {
      ...cfg,
      global: { ...cfg.global, [k]: { ...cfg.global[k], comprados: (cfg.global[k].comprados || 0) + qtd } },
    });
  } else {
    salvarConfig(slot, {
      ...cfg,
      rules: cfg.rules.map((r) => (String(r.id) === chave ? { ...r, comprados: (r.comprados || 0) + qtd } : r)),
    });
  }
}

const enviadores = {};
const pedidosLoja = new Map();
let seqLoja = 0;

export const temLojaPendente = (slot) => { for (const reqId of pedidosLoja.keys()) if (reqId.startsWith(`${slot}-`)) return true; return false; };

export function registrarEnviador(slot, fn) {
  const anterior = enviadores[slot];
  enviadores[slot] = fn;
  return () => {
    if (enviadores[slot] !== fn) return;
    if (anterior) enviadores[slot] = anterior; else delete enviadores[slot];
  };
}

export function comprarLojaSocket(slot, { kind, id, qty }) {
  return new Promise((resolve, reject) => {
    const enviar = enviadores[slot];
    if (!enviar) { reject(new Error('A conta ainda não está pronta para comprar (o jogo não carregou).')); return; }
    const reqId = `${slot}-${Date.now()}-${++seqLoja}`;
    const timer = setTimeout(() => {
      pedidosLoja.delete(reqId);
      reject(new Error('O jogo não respondeu à compra.'));
    }, 8000);
    pedidosLoja.set(reqId, { resolve, reject, timer });
    try {
      enviar({ reqId, kind, id, qty });
    } catch (err) {
      clearTimeout(timer);
      pedidosLoja.delete(reqId);
      reject(err);
    }
  });
}

export function registrarEvento(slot, ev) {
  const { tipo, dados = {} } = ev || {};
  const atualizar = (patch) => { status = { ...status, [slot]: { ...(status[slot] ?? {}), ...patch } }; };

  if (tipo === 'loja') {
    const pedido = pedidosLoja.get(dados.reqId);
    if (pedido) {
      clearTimeout(pedido.timer);
      pedidosLoja.delete(dados.reqId);
      if (dados.ok) pedido.resolve(dados);
      else pedido.reject(new Error(dados.erro || 'O jogo recusou a compra.'));
    }
    return;
  }

  if (tipo === 'comprada') {
    somarComprados(slot, String(dados.chave), Number(dados.qtd) || 0);
    return;
  }

  if (tipo === 'log') {
    if (LOGS_IGNORADOS.has(dados.status)) return;
    logs = { ...logs, [slot]: [{ ...dados }, ...(logs[slot] ?? [])].slice(0, MAX_LOGS) };
  }
  else if (tipo === 'preload') status = { ...status, [slot]: { preload: true } };
  else if (tipo === 'instalado') atualizar({ instalado: true });
  else if (tipo === 'pronto') atualizar({ pronto: true, socket: !!dados.socket || !!status[slot]?.socket });
  else if (tipo === 'conectado') atualizar({ socket: true, url: dados.url });
  else if (tipo === 'trafego') atualizar({ trafego: dados });
  else if (tipo === 'saldo') atualizar({ socket: true, saldo: dados });
  else if (tipo === 'erro') atualizar({ erro: dados });
  else if (tipo === 'varredura') atualizar({ varredura: { ...(status[slot]?.varredura ?? {}), [dados.regra]: dados } });
  else if (tipo === 'icones') { registrarIcones(dados.itens); return; }
  else if (tipo === 'catalogo') {
    for (const it of dados.itens || []) aprendidos[it.id] = it;
    registrarIcones(dados.itens);
    catalogoLista = montarCatalogo();
    persistirItens();
  }
  else if (tipo === 'captura') {
    (window.__pmCaptura = window.__pmCaptura || []).push({ slot, ...dados });
    if (window.__pmCaptura.length > 200) window.__pmCaptura.shift();
    console.log(`[captura:${dados.dir}]`, dados.msg);
    return;
  }
  else return;

  avisar();
}
