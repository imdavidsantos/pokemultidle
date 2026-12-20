import { useSyncExternalStore } from 'react';

export function createStore(inicial) {
  let estado = inicial;
  const ouvintes = new Set();

  const emit = () => ouvintes.forEach((f) => f());
  const subscribe = (f) => { ouvintes.add(f); return () => ouvintes.delete(f); };
  const get = () => estado;
  const set = (prox) => {
    const novo = typeof prox === 'function' ? prox(estado) : prox;
    if (Object.is(novo, estado)) return;
    estado = novo;
    emit();
  };
  const use = (seletor = (s) => s) => useSyncExternalStore(subscribe, () => seletor(estado));

  return { get, set, subscribe, emit, use };
}
