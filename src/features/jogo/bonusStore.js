import { useSyncExternalStore } from 'react';
import { createStore } from '../../shared/createStore';

let porSlot = {};
const SEM_BONUS = {};
const { subscribe: assinar, emit: avisar } = createStore();

export const lerBonus = (slot) => porSlot[slot] ?? SEM_BONUS;
export const useBonus = (slot) => useSyncExternalStore(assinar, () => lerBonus(slot));

// o jogo manda só o que mudou: junta com o que já tinha (pacote completo substitui)
export function registrarBonus(slot, dados) {
  const novo = dados?.completo ? {} : { ...porSlot[slot] };
  for (const p of ['twitch', 'kick']) if (dados?.[p]) novo[p] = { ...novo[p], ...dados[p] };
  porSlot = { ...porSlot, [slot]: novo };
  avisar();
}

export function limparBonus(slot) {
  if (!porSlot[slot]) return;
  porSlot = { ...porSlot, [slot]: undefined };
  avisar();
}
