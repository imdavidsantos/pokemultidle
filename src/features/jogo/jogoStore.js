// Se cada conta está conectada ao jogo (usado pelo painel RMT).
import { useSyncExternalStore } from 'react';
import { createStore } from '../../shared/createStore';

let status = {};
const SEM_STATUS = {};
const { subscribe: assinar, emit: avisar } = createStore();

export const useStatusJogo = (slot) => useSyncExternalStore(assinar, () => status[slot] ?? SEM_STATUS);

export function registrarEvento(slot, ev) {
  const tipo = ev?.tipo;
  if (tipo === 'preload') status = { ...status, [slot]: {} };
  else if (tipo === 'conectado' || tipo === 'saldo') {
    // alguns avisos não trazem o nível: mantém o último lido
    const nivel = Number(ev.dados?.nivelTreinador) || status[slot]?.nivel;
    status = { ...status, [slot]: { socket: true, nivel } };
  }
  else return;
  avisar();
}
