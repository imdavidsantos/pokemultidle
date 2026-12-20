import { useCallback, useRef, useState } from 'react';
import { QTD_MIN, clampQtd, pausa } from '../utils/loja';
import { registrarIcones } from '../../sniper/sniperStore';

/**
 * Toda a lógica do painel de estoque: ler os itens do jogo, controlar a quantidade
 * digitada em cada card e comprar. O RestockPanel só desenha o que vem daqui.
 */
export default function useRestock({ onList, onBuy }) {
  const [itens, setItens] = useState(null);
  const [erro, setErro] = useState('');
  const [qtds, setQtds] = useState({});
  const [status, setStatus] = useState({});
  const [msgs, setMsgs] = useState({});

  const onListRef = useRef(onList);
  onListRef.current = onList;

  const lendo = useRef(null);
  const carregar = useCallback(() => {
    if (lendo.current) return lendo.current;
    lendo.current = (async () => {
      try {
        setErro('');
        const lista = (await onListRef.current()) ?? [];
        registrarIcones(lista);
        setItens(lista);
      } catch (err) {
        console.warn('Falha ao listar itens:', err);
        setErro(err?.message || 'Não foi possível ler os itens do jogo.');
        setItens([]);
      } finally {
        lendo.current = null;
      }
    })();
    return lendo.current;
  }, []);

  const marcar = (id, valor) => {
    setStatus((s) => ({ ...s, [id]: valor }));
    if (valor === 'ok' || valor === 'err') {
      setTimeout(() => setStatus((s) => ({ ...s, [id]: undefined })), 1500);
    }
  };

  const setQtd = useCallback((id, valor) => {
    setQtds((q) => ({ ...q, [id]: valor }));
  }, []);

  const normalizarQtd = (id) => {
    const v = qtds[id];
    if (v !== undefined && v !== '') setQtd(id, String(clampQtd(v)));
  };

  const comprar = async (item) => {
    const qtd = clampQtd(qtds[item.id] || QTD_MIN);
    setQtd(item.id, String(qtd));
    setMsgs((m) => ({ ...m, [item.id]: '' }));
    marcar(item.id, 'buying');

    try {
      const feito = await onBuy(item.id, qtd);
      if (feito === false) { marcar(item.id, undefined); return; }
      marcar(item.id, 'ok');
      await pausa(400);
      await carregar();
    } catch (err) {
      console.warn('Falha ao comprar:', err);
      setMsgs((m) => ({ ...m, [item.id]: err?.message || 'Erro desconhecido' }));
      marcar(item.id, 'err');
      if (err?.precoAtualizado) await carregar();
    }
  };

  return { itens, erro, qtds, status, msgs, setQtd, normalizarQtd, comprar, carregar };
}
