import { createStore } from '../../shared/createStore';
import { gravarJson, lerJson } from '../../shared/storage';

// Regras da "Venda automática" (guardadas no app). Cada regra:
//   { id, ativa, slot, itemId, nome, manter, qtdAnuncio, moeda: 'gold' | 'orb', modo: 'fixo' | 'menor', preco, desconto }
//   slot: conta que anuncia · manter: quantas unidades ficam sempre com a conta · qtdAnuncio: unidades por anúncio
//   modo 'fixo' = preço `preco` por unidade · modo 'menor' = menor preço do mercado menos `desconto`, nunca abaixo de `preco` (piso)
const CHAVE = 'pokemultidle-venda-auto-v1';
const salvo = lerJson(CHAVE, null);
const store = createStore({ regras: Array.isArray(salvo?.regras) ? salvo.regras : [] });
store.subscribe(() => gravarJson(CHAVE, store.get()));

export const useVendaAuto = () => store.use();
export const lerVendaAuto = () => store.get();

export function adicionarRegraVenda(regra) {
  store.set((s) => ({ ...s, regras: [...s.regras, { ativa: true, ...regra, id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}` }] }));
}
export const atualizarRegraVenda = (id, patch) => {
  store.set((s) => ({ ...s, regras: s.regras.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  if (patch.ativa === false) limparStatusVenda(id);
};
export const removerRegraVenda = (id) => {
  store.set((s) => ({ ...s, regras: s.regras.filter((r) => r.id !== id) }));
  limparStatusVenda(id);
};

// Situação de cada regra, escrita pelo motor (vendaAutoMotor.js): { tipo: 'ok' | 'erro' | 'espera', texto, em }. Não é salva.
const statusStore = createStore({});
export const useStatusVendaAuto = () => statusStore.use();
export const definirStatusVenda = (id, st) => statusStore.set((s) => ({ ...s, [id]: { ...st, em: Date.now() } }));
export function limparStatusVenda(id) {
  statusStore.set((s) => {
    if (!(id in s)) return s;
    const { [id]: _fora, ...resto } = s;   // eslint-disable-line no-unused-vars
    return resto;
  });
}
