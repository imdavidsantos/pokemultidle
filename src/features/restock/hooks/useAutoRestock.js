import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clampQtd, pausa } from '../utils/loja';

const CHAVE = 'pokemultidle-restock-auto-v1';
const RESTAURAR_LIGADO = true;
export const INTERVALO_LISTA = 30 * 60 * 1000;
const ESPERA_COMPRA = 20000;
const ESPERA_APOS_PRONTO = 5000;
const RETRY_MS = 60 * 1000;
export const MAX_LIMITE = 1000000;

export const GRUPOS = [
  { id: 'pokebola', titulo: 'Pokébola', casa: /ball/i, limite: 3000, compra: 3000 },
  { id: 'revive', titulo: 'Revive', casa: /revive/i, limite: 200, compra: 200 },
  { id: 'potion', titulo: 'Potion', casa: /potion/i, limite: 1000, compra: 1000 },
];

const padrao = () => Object.fromEntries(
  GRUPOS.map((g) => [g.id, { ativo: false, itemId: '', limite: g.limite, compra: g.compra }]),
);

function lerConfig(chave) {
  try {
    const bruto = JSON.parse(localStorage.getItem(`${CHAVE}:${chave}`) || '{}');
    const base = padrao();
    for (const g of GRUPOS) {
      const c = bruto[g.id] || {};
      base[g.id] = { ...base[g.id], ...c, ativo: RESTAURAR_LIGADO ? c.ativo === true : false };
    }
    return base;
  } catch {
    return padrao();
  }
}

// Item sem preço (preco == null, aparece "Preço: —" na loja) não dá para comprar.
// (itens vindos do inventário do jogo trazem `compravel`; Revive/Potion compram mesmo sem preço conhecido)
export const temPreco = (item) => (item.compravel !== undefined ? item.compravel : item.preco != null && Number(item.preco) > 0);

const MOEDAS_OURO = ['ouro', 'gold', 'coin', 'coins'];
const compraComOuro = (item) => temPreco(item) && MOEDAS_OURO.includes(String(item.moeda || 'ouro').toLowerCase());

const candidatos = (grupo, itens) => (itens || []).filter(
  (i) => (i.grupo === grupo.id || grupo.casa.test(String(i.nome || ''))) && compraComOuro(i),
);

function resolver(grupo, cfgGrupo, itens, quedas) {
  const cands = candidatos(grupo, itens);
  if (!cands.length) return null;
  if (cfgGrupo.itemId) return cands.find((i) => String(i.id) === String(cfgGrupo.itemId)) || null;
  return [...cands].sort((a, b) => ((quedas[b.id] || 0) - (quedas[a.id] || 0)) || (b.qtd - a.qtd))[0];
}

export default function useAutoRestock({ itens, erro, carregar, onBuy, chave = 'default', pronto = true }) {
  const [cfg, setCfg] = useState(() => lerConfig(chave));
  const [estados, setEstados] = useState({});
  const [quedas, setQuedas] = useState({});

  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const itensRef = useRef(itens); itensRef.current = itens;
  const carregarRef = useRef(carregar); carregarRef.current = carregar;
  const onBuyRef = useRef(onBuy); onBuyRef.current = onBuy;
  const prontoRef = useRef(pronto); prontoRef.current = pronto;
  const quedasRef = useRef({});
  const ultimo = useRef({});
  const ultimaCompra = useRef({});
  const ocupado = useRef(false);

  useEffect(() => {
    try { localStorage.setItem(`${CHAVE}:${chave}`, JSON.stringify(cfg)); } catch { }
  }, [cfg, chave]);

  useEffect(() => {
    if (!itens) return;
    const q = { ...quedasRef.current };
    let mudou = false;
    for (const it of itens) {
      const ant = ultimo.current[it.id];
      if (ant !== undefined && it.qtd < ant) { q[it.id] = (q[it.id] || 0) + (ant - it.qtd); mudou = true; }
      ultimo.current[it.id] = it.qtd;
    }
    if (mudou) { quedasRef.current = q; setQuedas(q); }
  }, [itens]);

  const marcar = (id, patch) => setEstados((s) => ({ ...s, [id]: { ...s[id], ...patch } }));

  const avaliar = useCallback(async () => {
    // no modo Sem jogo quem compra é o electron/farm.js
    if (window.__pmSemJogo || ocupado.current || !prontoRef.current) return;
    const lista = itensRef.current;
    if (!lista || !lista.length) return;

    for (const g of GRUPOS) {
      const c = cfgRef.current[g.id];
      if (!c.ativo) continue;

      const alvo = resolver(g, c, lista, quedasRef.current);
      if (!alvo) { marcar(g.id, { situacao: 'erro', msg: 'Item não encontrado na loja.' }); continue; }

      const limite = Number(c.limite) || 0;
      if (limite <= 0 || alvo.qtd >= limite) { marcar(g.id, { situacao: 'ok', msg: '' }); continue; }
      if (Date.now() - (ultimaCompra.current[g.id] || 0) < ESPERA_COMPRA) continue;

      ocupado.current = true;
      ultimaCompra.current[g.id] = Date.now();
      const qtd = clampQtd(c.compra);
      marcar(g.id, { situacao: 'comprando', msg: `Comprando ${qtd.toLocaleString('pt-BR')} × ${alvo.nome}…` });
      try {
        const feito = await onBuyRef.current(alvo.id, qtd, { auto: true });
        if (feito === false) throw new Error('A compra foi recusada ou cancelada.');
        marcar(g.id, { situacao: 'ok', msg: `Comprou ${qtd.toLocaleString('pt-BR')} × ${alvo.nome}.` });
        await pausa(1500);
        await carregarRef.current();
      } catch (err) {
        console.warn('Auto-reabastecimento falhou:', err);
        setCfg((atual) => ({ ...atual, [g.id]: { ...atual[g.id], ativo: false } }));
        marcar(g.id, { situacao: 'erro', msg: `Parou: ${err?.message || 'erro desconhecido'}` });
      } finally {
        ocupado.current = false;
      }
      return;
    }
  }, []);

  const gatilho = GRUPOS.map((g) => `${cfg[g.id].ativo}:${cfg[g.id].itemId}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { avaliar(); }, [itens, gatilho]);

  const ligado = GRUPOS.some((g) => cfg[g.id].ativo);

  useEffect(() => {
    if (!ligado) return undefined;
    const t = setInterval(() => carregarRef.current(), INTERVALO_LISTA);
    return () => clearInterval(t);
  }, [ligado]);

  useEffect(() => {
    if (!ligado || !pronto) return undefined;
    const t = setTimeout(() => carregarRef.current(), ESPERA_APOS_PRONTO);
    return () => clearTimeout(t);
  }, [ligado, pronto]);

  useEffect(() => {
    if (!ligado || !pronto) return undefined;
    if (!erro && itens && itens.length) return undefined;
    const t = setTimeout(() => carregarRef.current(), RETRY_MS);
    return () => clearTimeout(t);
  }, [ligado, pronto, erro, itens]);

  const atualizar = useCallback((id, patch) => {
    setCfg((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
  }, []);

  const grupos = useMemo(() => GRUPOS.map((g) => {
    const c = cfg[g.id];
    return {
      id: g.id,
      titulo: g.titulo,
      cfg: c,
      candidatos: candidatos(g, itens),
      alvo: resolver(g, c, itens, quedas),
      estado: estados[g.id] || {},
    };
  }), [cfg, itens, quedas, estados]);

  return { grupos, atualizar };
}
