import { createStore } from '../../shared/createStore';

// Dados do mercado (painel RMT), por conta. Tudo vem dos pacotes que o jogo já manda (ver webview-preload.js):
//   catalogo: [{ id, nome, icone, categoria }]      (welcome)
//   resumo:   { [itemId]: { anuncios, unidades, minGold, minOrb, em } }
//   especies: { moeda, total, porPagina, paginas: { [n]: { itens, em } }, em }   (uma entrada por página que o jogo devolveu)
//   ofertas:  { itemId, moeda, linhas: [...], em }
//   pokemons: idem, com itens = [{ id, vendedor, preco, moeda, qtd, compravelEm, campos }]   (anúncios de Pokémon)
//   meus:     { total, linhas: [{ id, preco, moeda, qtd, estado, compravelEm, criadoEm, expiraEm, campos }], em }   (meus anúncios; aba 'meus' do jogo)
//   meusPedido: { aprendido, erro? }   (o app já aprendeu o pedido que o jogo usa para listar os meus anúncios?)
//   vendas:   { total, porPagina, paginas: { [n]: { linhas, em } }, em }   (histórico de VENDAS da própria conta; linhas = [{ id, descricao, moeda, valor (líquido), bruto, comprador, em, tipo, ficha }])
//   meusPokemons: { lista: [{ id, speciesId, nome, apelido, level, nota, potencia, shiny, ivTotal, quality, tipos }], em }   (Pokémon da conta, lidos dos pacotes do jogo)
//   historico: { pagina, porPagina, temMais, linhas: [{ id, descricao, moeda, bruto, vendedor, comprador, em }], em }   (vendas recentes de um item)
const VAZIO = Object.freeze({ catalogo: [], resumo: {}, especies: null, ofertas: null, pokemons: null, historico: null, vendas: null, meusPokemons: null, meus: null, meusPedido: null });
const store = createStore({});

const enviadores = {};   // slot -> (pedido) => void   (o GameView registra: manda ao webview)

export function registrarEnviadorMercado(slot, fn) {
  enviadores[slot] = fn;
  entregarPedidoMeus(slot);
  entregarQuerPokes(slot);
  return () => { if (enviadores[slot] === fn) delete enviadores[slot]; };
}

// A lista dos Pokémon da conta só é enviada pelo preload enquanto a aba "Anunciar Pokémon" está aberta (evita mandar milhares de Pokémon à toa).
const querPokes = new Set();   // slots (como texto) que estão com a aba aberta
const entregarQuerPokes = (slot) => { if (querPokes.has(String(slot))) { try { enviadores[slot]?.({ acao: 'querPokemons', ligar: true }); } catch { /* webview ainda não pronto */ } } };
export function querMeusPokemons(slot, ligar) {
  if (ligar) querPokes.add(String(slot)); else querPokes.delete(String(slot));
  try { enviadores[slot]?.({ acao: 'querPokemons', ligar: !!ligar }); } catch { /* webview ainda não pronto */ }
}

// Pedido de LEITURA ao jogo ({ t: 'market.itens' | 'market.item' | 'market.especies', ... }). Devolve false se a conta não está pronta.
export function pedirMercado(slot, msg) {
  const enviar = enviadores[slot];
  if (!enviar) return false;
  try { enviar({ acao: 'pedir', msg }); return true; } catch { return false; }
}

// Pedido que o jogo usa para listar os MEUS anúncios: aprendido uma vez (preload) e guardado aqui, vale para todas as contas e reaberturas do app
const CHAVE_PEDIDO_MEUS = 'rmt:pedidoMeus';
let pedidoMeus = null;
try { pedidoMeus = JSON.parse(localStorage.getItem(CHAVE_PEDIDO_MEUS) || 'null'); } catch { pedidoMeus = null; }
const entregarPedidoMeus = (slot) => { if (pedidoMeus) { try { enviadores[slot]?.({ acao: 'definirMeus', pedido: pedidoMeus }); } catch { /* webview ainda não pronto */ } } };

// Pede ao jogo a lista dos MEUS anúncios (só leitura). O preload repete o pedido que o próprio jogo faz ao abrir a aba "Meus anúncios".
export function pedirMeusAnuncios(slot) {
  const enviar = enviadores[slot];
  if (!enviar) return false;
  try { enviar({ acao: 'meus', pedido: pedidoMeus }); return true; } catch { return false; }
}

// Pede ao jogo uma página do histórico de VENDAS da conta (só leitura; 0 = a mais recente)
export function pedirVendas(slot, pagina = 0) {
  const enviar = enviadores[slot];
  if (!enviar) return false;
  try { enviar({ acao: 'vendas', pagina }); return true; } catch { return false; }
}

// Junta a página que acabou de chegar às anteriores (o painel RMT pede todas as páginas; o sniper continua só na primeira)
function juntarPagina(atual, dados, itens, em) {
  return {
    moeda: dados.moeda,
    total: Number(dados.total) || 0,
    porPagina: Number(dados.porPagina) || 0,
    paginas: { ...(atual?.paginas || {}), [Number(dados.pagina) || 0]: { itens, em } },
    em,
  };
}

// Pedidos que esperam resposta do jogo (comprar / abrir): reqId -> { resolve, reject, timer }
const pendentes = new Map();
let seqPedido = 0;

// Tem comprar/anunciar/remover/abrir esperando resposta do jogo desta conta? (a recarga automática espera isso acabar)
export const temPedidoPendente = (slot) => { for (const reqId of pendentes.keys()) if (reqId.startsWith(`${slot}-`)) return true; return false; };

function pedirComResposta(slot, acao, dados, limiteMs) {
  return new Promise((resolve, reject) => {
    const enviar = enviadores[slot];
    if (!enviar) { reject(new Error('A conta ainda não está pronta (o jogo não carregou).')); return; }
    const reqId = `${slot}-${Date.now()}-${++seqPedido}`;
    const timer = setTimeout(() => { pendentes.delete(reqId); reject(new Error('O jogo não respondeu.')); }, limiteMs);
    pendentes.set(reqId, { resolve, reject, timer });
    try { enviar({ acao, reqId, ...dados }); } catch (err) { clearTimeout(timer); pendentes.delete(reqId); reject(err); }
  });
}

// Compra o anúncio `id` na conta `slot`. Resolve { detalhe } quando o servidor confirma; rejeita com o motivo em
// err.message e a categoria em err.motivo: 'liberacao' | 'vendido' | 'saldo' | 'erro'.
// nome/tipo/itemId/compravelEm ajudam o jogo a reconhecer a confirmação e a explicar por que não comprou.
export const comprarAnuncio = (slot, { id, qtd, preco, moeda, nome, tipo, itemId, compravelEm }) =>
  pedirComResposta(slot, 'comprar', { id, qtd, preco, moeda, nome, tipoAnuncio: tipo, itemId, compravelEm }, 11000);
// Anuncia `qtd` unidades do item `itemId` a `preco` (por unidade) na conta `slot`. Resolve quando o jogo confirma; rejeita com o motivo em err.message.
export const anunciarItem = (slot, { itemId, nome, qtd, preco, moeda }) =>
  pedirComResposta(slot, 'anunciar', { itemId, nome, qtd, preco, moeda }, 11000);
// Anuncia o Pokémon `pokemonId` (um só, 1 dia) a `preco` na conta `slot`. Resolve quando o jogo recebe o pedido; rejeita com o motivo em err.message.
export const anunciarPokemon = (slot, { pokemonId, nome, preco, moeda }) =>
  pedirComResposta(slot, 'anunciarPokemon', { pokemonId, nome, preco, moeda }, 11000);
// Remove (cancela) um anúncio MEU `id` na conta `slot`. Resolve quando o pedido foi enviado; rejeita com o motivo em err.message.
export const removerAnuncio = (slot, { id, nome, tipo }) =>
  pedirComResposta(slot, 'removerAnuncio', { id, nome, tipoAnuncio: tipo }, 11000);
// Edita um anúncio MEU: manda os valores finais (preco, moeda). O jogo só aceita mudar preço e moeda.
export const editarAnuncio = (slot, { id, nome, tipo, preco, moeda }) =>
  pedirComResposta(slot, 'editarAnuncio', { id, nome, tipoAnuncio: tipo, preco, moeda }, 11000);
// Leva o jogo da conta `slot` até a tela de anunciar do tipo `tipo` ('item' | 'pokemon' | 'diamante').
export const abrirTelaAnunciar = (slot, tipo) => pedirComResposta(slot, 'abrirAnunciar', { tipoAnuncio: tipo }, 9000);
// Abre o market RMT no jogo da conta `slot` e clica no anúncio `id`.
export const abrirAnuncioNoJogo = (slot, id) => pedirComResposta(slot, 'abrir', { id }, 45000);   // passa as páginas do jogo até achar o card, por isso o limite é maior

// Abre a DM (conversa) com o vendedor do anúncio `id` na conta `slot`: abre o market do jogo, acha o card e clica no botão de DM
// do próprio jogo (mandar só { t: 'comercio.abrir', anuncioId } não faz o jogo mostrar a conversa).
export const abrirDmAnuncio = (slot, id, nome) => pedirComResposta(slot, 'abrir', { id, nome, modo: 'dm' }, 45000);

const atualizar = (slot, fn) => store.set((s) => ({ ...s, [slot]: fn(s[slot] || VAZIO) }));

// Chamado pelo GameView com cada evento que vem do jogo: { tipo, dados }
export function registrarMercado(slot, ev) {
  const { tipo, dados = {} } = ev || {};
  const em = Date.now();
  if (tipo === 'mercadoResposta') {
    const pedido = pendentes.get(dados.reqId);
    if (pedido) {
      clearTimeout(pedido.timer);
      pendentes.delete(dados.reqId);
      if (dados.ok) pedido.resolve(dados);
      else pedido.reject(Object.assign(new Error(dados.erro || 'O jogo recusou.'), { motivo: dados.motivo || 'erro' }));
    }
    return;
  }
  if (tipo === 'preload' || tipo === 'instalado') { entregarPedidoMeus(slot); entregarQuerPokes(slot); }   // o jogo desta conta (re)carregou: entrega o pedido já aprendido
  if (tipo === 'mercadoMeusPedido' && dados.pedido) {
    pedidoMeus = dados.pedido;
    try { localStorage.setItem(CHAVE_PEDIDO_MEUS, JSON.stringify(pedidoMeus)); } catch { /* sem storage */ }
    for (const outro of Object.keys(enviadores)) if (outro !== String(slot)) entregarPedidoMeus(outro);   // as outras contas aprendem junto
  }
  if (tipo === 'mercadoCatalogo') {
    atualizar(slot, (m) => ({ ...m, catalogo: dados.itens || [] }));
  } else if (tipo === 'mercadoItens') {
    atualizar(slot, (m) => {
      const resumo = { ...m.resumo };
      for (const [id, lin] of Object.entries(dados.resumo || {})) resumo[id] = { ...lin, em };
      return { ...m, resumo };
    });
  } else if (tipo === 'mercadoEspecies') {
    atualizar(slot, (m) => ({ ...m, especies: juntarPagina(m.especies, dados, dados.lista || [], em) }));
  } else if (tipo === 'mercadoPokemons') {
    atualizar(slot, (m) => ({ ...m, pokemons: juntarPagina(m.pokemons, dados, dados.linhas || [], em) }));
  } else if (tipo === 'mercadoHistorico') {
    atualizar(slot, (m) => ({ ...m, historico: { pagina: dados.pagina, porPagina: dados.porPagina, temMais: !!dados.temMais, linhas: dados.linhas || [], em } }));
  } else if (tipo === 'mercadoVendas') {
    atualizar(slot, (m) => ({
      ...m,
      vendas: {
        total: Number(dados.total) || m.vendas?.total || 0,
        porPagina: Number(dados.porPagina) || m.vendas?.porPagina || 0,
        paginas: { ...(m.vendas?.paginas || {}), [Number(dados.pagina) || 0]: { linhas: dados.linhas || [], em } },
        erro: dados.erro || null,
        em,
      },
    }));
  } else if (tipo === 'mercadoMeusPokemons') {
    atualizar(slot, (m) => ({ ...m, meusPokemons: { lista: dados.lista || [], em } }));
  } else if (tipo === 'mercadoMeus') {
    atualizar(slot, (m) => ({ ...m, meus: { total: Number(dados.total) || 0, linhas: dados.linhas || [], em } }));
  } else if (tipo === 'mercadoMeusPedido') {
    atualizar(slot, (m) => ({ ...m, meusPedido: { aprendido: !!dados.aprendido, erro: dados.erro || null, em } }));
  } else if (tipo === 'mercadoOfertas') {
    atualizar(slot, (m) => ({ ...m, ofertas: { itemId: dados.itemId, moeda: dados.moeda, linhas: dados.linhas || [], em } }));
  }
}

export const useMercado = (slot) => store.use((s) => s[slot] || VAZIO);
export const lerMercado = (slot) => store.get()[slot] || VAZIO;   // leitura fora do React (motor da venda automática)
// Primeira das contas (na ordem dada) que já recebeu o catálogo do jogo. Devolve só o slot: o painel não re-renderiza a cada atualização de outras contas.
export const usePrimeiraContaComCatalogo = (slots) => store.use((s) => slots.find((x) => s[x]?.catalogo?.length));