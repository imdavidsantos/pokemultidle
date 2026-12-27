// Estado vindo do jogo: conexão de cada conta, e ícones dos itens.
import { useSyncExternalStore } from 'react';
import { createStore } from '../../shared/createStore';

let status = {};
const SEM_STATUS = {};
const { subscribe: assinar, emit: avisar } = createStore();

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

export const useIconeItem = (id) => useSyncExternalStore(assinar, () => (id != null ? icones[String(id)] ?? null : null), () => null);
export const useStatusJogo = (slot) => useSyncExternalStore(assinar, () => status[slot] ?? SEM_STATUS);

export function registrarEvento(slot, ev) {
  const { tipo, dados = {} } = ev || {};
  const atualizar = (patch) => { status = { ...status, [slot]: { ...(status[slot] ?? {}), ...patch } }; };

  if (tipo === 'preload') status = { ...status, [slot]: { preload: true } };
  else if (tipo === 'instalado') atualizar({ instalado: true });
  else if (tipo === 'conectado') atualizar({ socket: true, url: dados.url });
  else if (tipo === 'trafego') atualizar({ trafego: dados });
  else if (tipo === 'saldo') atualizar({ socket: true, saldo: dados });
  else if (tipo === 'erro') atualizar({ erro: dados });
  else if (tipo === 'icones' || tipo === 'catalogo') { registrarIcones(dados.itens); return; }
  else if (tipo === 'captura') { console.log(`[captura:${dados.dir}]`, dados.msg); return; }
  else return;

  avisar();
}
