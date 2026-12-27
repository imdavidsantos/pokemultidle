import { createStore } from '../../shared/createStore';

const store = createStore({});

// Onde o jogo guarda os ícones (conferido no F12): bolas em .../ui/ball-ultra.png, itens do market em .../markitems/max_revive.png
const ORIGEM = 'https://pokeidle.io';
// O items.json aponta para /assets/markitems/x.png, mas o jogo serve esses arquivos em /assets/site/assets/markitems/x.png
const corrigirIcone = (url) => (url ? url.replace(/^(https?:\/\/[^/]+)\/assets\/(markitems|ui)\//, '$1/assets/site/assets/$2/') : url);
const iconeMarket = (nome) => (nome && !/^Item #/.test(nome)
  ? `${ORIGEM}/assets/site/assets/markitems/${String(nome).toLowerCase().trim().replace(/\s+/g, '_')}.png`
  : null);

export function registrarInventario(slot, d) {
  if (!d || typeof d !== 'object') return;
  store.set((s) => {
    const ant = s[slot] || {};
    return {
      ...s,
      [slot]: {
        items: d.items || {},
        balls: d.balls || {},
        nomes: { ...(ant.nomes || {}), ...(d.nomes || {}) },
        bolas: d.bolas || ant.bolas || [],
        auto: d.auto || ant.auto || { revive: [], potion: [] },
        em: Date.now(),
      },
    };
  });
}

const lerInventario = (slot) => store.get()[slot] || null;
export const useInventario = (slot) => store.use((s) => s[slot] || null);

export function listarDoSocket(slot) {
  const inv = lerInventario(slot);
  if (!inv) return null;
  return Object.entries(inv.items).map(([id, qtd]) => {
    const nome = inv.nomes[id]?.nome || `Item #${id}`;
    return { id: `i${id}`, nome, qtd, icone: corrigirIcone(inv.nomes[id]?.icone) || iconeMarket(nome) };
  });
}
