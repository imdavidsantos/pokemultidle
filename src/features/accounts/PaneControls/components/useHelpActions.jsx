import React, { useState } from 'react';
import { StockIcon } from '../../../../shared/icons/StockIcon';
import { BoltIcon } from '../../../../shared/icons/BoltIcon';
import { IMG } from '../../rmt/config';

// Ações do menu de ajuda. Para acrescentar uma nova, é só colocar mais um item na lista.
export default function useHelpActions({ onCopySheet, onToggleRestock, onSellDepot, onToggleUltraJogo, onToggleRmt, onToggleTwitch, onToggleKick }) {
  // resultado de cada ação: { [id]: { tipo: 'ok' | 'err', msg? } }
  const [feedback, setFeedback] = useState({});

  // Roda a ação e mostra ✓ ou ⚠ por um instante
  const executar = (id, fn) => async () => {
    try {
      const resultado = await fn();
      setFeedback((f) => ({ ...f, [id]: { tipo: 'ok', resultado } }));
    } catch (err) {
      console.warn(`Ação "${id}" falhou:`, err);
      setFeedback((f) => ({ ...f, [id]: { tipo: 'err', msg: err?.message } }));
    }
    setTimeout(() => setFeedback((f) => ({ ...f, [id]: undefined })), 2500);
  };

  const tipo = (id) => feedback[id]?.tipo;
  const icone = (id, padrao) => (tipo(id) === 'ok' ? '✓' : tipo(id) === 'err' ? '⚠' : padrao);

  return [
    {
      id: 'copy-sheet',
      icon: icone('copy-sheet', '📋'),
      label: tipo('copy-sheet') === 'ok' ? 'Ficha copiada!' : tipo('copy-sheet') === 'err' ? 'Não foi possível copiar' : 'Copiar ficha do pokémon',
      onClick: executar('copy-sheet', onCopySheet),
      fechaMenu: true,
    },
    {
      id: 'restock',
      icon: <StockIcon />,
      label: 'Reabastecer itens',
      onClick: onToggleRestock,
      fechaMenu: true,
    },
    {
      id: 'sell-depot',
      icon: icone('sell-depot', '💰'),
      label: tipo('sell-depot') === 'ok'
        ? 'Confirme a venda no jogo'
        : tipo('sell-depot') === 'err'
          ? (feedback['sell-depot'].msg || 'Não foi possível abrir a venda')
          : 'Vender todo o Depot',
      onClick: executar('sell-depot', onSellDepot),
      fechaMenu: true,
    },
    {
      id: 'ultra-jogo',
      icon: tipo('ultra-jogo') ? icone('ultra-jogo', null) : <BoltIcon />,
      label: tipo('ultra-jogo') === 'ok'
        ? (feedback['ultra-jogo'].resultado ? 'Modo economia ligado' : 'Modo economia desligado')
        : tipo('ultra-jogo') === 'err'
          ? (feedback['ultra-jogo'].msg || 'Não foi possível alternar o modo')
          : 'Modo economia (jogo)',
      onClick: executar('ultra-jogo', onToggleUltraJogo),
      fechaMenu: true,
    },
    {
      id: 'rmt',
      icon: <img src={IMG.gema} width="18" height="18" alt="" draggable={false} />,
      label: 'Vender no market RMT',
      onClick: onToggleRmt,
      fechaMenu: true,
    },
    {
      id: 'twitch-pontos',
      icon: '💜',
      label: 'Pontos da Twitch',
      onClick: onToggleTwitch,
      fechaMenu: true,
    },
    {
      id: 'kick-pontos',
      icon: '💚',
      label: 'Pontos da Kick',
      onClick: onToggleKick,
      fechaMenu: true,
    },
  ];
}
