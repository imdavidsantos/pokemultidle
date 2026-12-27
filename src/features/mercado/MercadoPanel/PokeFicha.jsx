import React from 'react';
import { BANDAS_NOTA, faixaNota, fmtDecimal } from '../mercadoUtils';

export const IVS = [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spAtk', 'SpA'], ['spDef', 'SpD'], ['speed', 'SPD']];

export function Nota({ nota }) {
  const n = Math.max(0, Math.min(10, Number(nota) || 0));
  const faixa = faixaNota(n);
  const frac = n >= 10 ? 1 : n - Math.floor(n);
  return (
    <span className="merc__nota" style={{ '--cor': BANDAS_NOTA[faixa] }} title={`Nota ${fmtDecimal(n)} de 10`}>
      <b>{fmtDecimal(n)}</b>
      <span className="merc__nota-bar" aria-hidden="true">
        {BANDAS_NOTA.map((cor, i) => (
          <i key={cor} style={i < faixa ? { background: cor } : i === faixa ? { background: `linear-gradient(90deg, ${cor} ${frac * 100}%, rgba(255,255,255,.12) ${frac * 100}%)` } : undefined} />
        ))}
      </span>
    </span>
  );
}
