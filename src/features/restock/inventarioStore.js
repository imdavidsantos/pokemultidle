import { createStore } from '../../shared/createStore';
import { lerCachePrecos } from './utils/precos';
import { lerJson, gravarJson } from '../../shared/storage';

const store = createStore({});

// Onde o jogo guarda os ícones (conferido no F12): bolas em .../ui/ball-ultra.png, itens do market em .../markitems/max_revive.png
const ORIGEM = 'https://pokeidle.io';
const iconeBola = (nome) => {
  const nm = String(nome || '').toLowerCase().replace(/\s*ball$/, '').trim().replace(/\s+/g, '-');
  return nm ? `${ORIGEM}/assets/site/assets/ui/ball-${nm}.png` : null;
};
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

// O jogo só manda o que você TEM: quando um item zera, ele some do inventário e, sem isso, sumiria também da lista
// do reabastecimento (e o automático nunca mais compraria). Por isso guardamos, por conta, tudo o que já foi visto
// (nome, ícone, preço, grupo) e, quando o item some do inventário, ele volta à lista com qtd 0.
const CHAVE_VISTOS = 'pokemultidle-itens-vistos-v1';
let vistosMem = null;

const lerVistos = () => {
  if (!vistosMem) {
    const salvo = lerJson(CHAVE_VISTOS);
    vistosMem = salvo && typeof salvo === 'object' && !Array.isArray(salvo) ? salvo : {};
  }
  return vistosMem;
};

const mesclarVisto = (ant, novo) => ({
  ...ant,
  ...novo,
  icone: novo.icone ?? ant?.icone ?? null,
  preco: novo.preco ?? ant?.preco ?? null,
  grupo: novo.grupo ?? ant?.grupo ?? null,
  compravel: novo.compravel || ant?.compravel || false,
});

function lembrarVistos(slot, lista) {
  const todos = lerVistos();
  const doSlot = todos[slot] || {};
  const novoSlot = { ...doSlot };
  let mudou = false;
  for (const { qtd, ...info } of lista) {   // eslint-disable-line no-unused-vars
    if (info.nome && /^(Item|Ball) #/.test(info.nome)) continue;
    const junto = mesclarVisto(doSlot[info.id], info);
    if (JSON.stringify(junto) !== JSON.stringify(doSlot[info.id])) { novoSlot[info.id] = junto; mudou = true; }
  }
  if (mudou) {
    vistosMem = { ...todos, [slot]: novoSlot };
    gravarJson(CHAVE_VISTOS, vistosMem);
  }
  return novoSlot;
}

export const lerInventario = (slot) => store.get()[slot] || null;
export const useInventario = (slot) => store.use((s) => s[slot] || null);

export function listarDoSocket(slot) {
  const inv = lerInventario(slot);
  if (!inv) return null;
  const precos = lerCachePrecos()?.precos ?? {};
  const lista = [];

  for (const [id, qtd] of Object.entries(inv.balls)) {
    const cat = inv.bolas.find((b) => String(b.id) === String(id));
    const preco = cat?.priceGold ?? null;
    const compravel = !!cat?.compravel && preco > 0;
    lista.push({
      id: `b${id}`,
      nome: cat?.nome || `Ball #${id}`,
      qtd,
      icone: cat?.icone || iconeBola(cat?.nome),
      preco,
      moeda: 'ouro',
      compravel,
      grupo: compravel ? 'pokebola' : null,
    });
  }

  for (const [id, qtd] of Object.entries(inv.items)) {
    const num = Number(id);
    const grupo = inv.auto.revive.includes(num) ? 'revive' : inv.auto.potion.includes(num) ? 'potion' : null;
    const p = precos[`i${id}`];
    const nome = inv.nomes[id]?.nome || `Item #${id}`;
    lista.push({
      id: `i${id}`,
      nome,
      qtd,
      icone: corrigirIcone(inv.nomes[id]?.icone) || iconeMarket(nome),
      preco: p?.unit ?? null,
      moeda: p?.moeda ?? 'ouro',
      compravel: p?.unit != null || grupo != null,
      grupo,
    });
  }

  const vistos = lembrarVistos(slot, lista);
  const naLista = new Set(lista.map((i) => i.id));
  for (const [id, v] of Object.entries(vistos)) {
    if (naLista.has(id)) continue;
    const p = id.startsWith('i') ? precos[id] : null;
    const num = Number(id.slice(1));
    const grupo = id.startsWith('i')
      ? (inv.auto.revive.includes(num) ? 'revive' : inv.auto.potion.includes(num) ? 'potion' : v.grupo ?? null)
      : v.grupo ?? null;
    const preco = p?.unit ?? v.preco ?? null;
    lista.push({
      ...v,
      qtd: 0,
      preco,
      moeda: p?.moeda ?? v.moeda ?? 'ouro',
      compravel: v.compravel || grupo != null,
      grupo,
    });
  }
  return lista;
}
