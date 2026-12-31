import React, { useEffect, useState } from 'react';
import { useBonus } from '../../../jogo/bonusStore';
import { resumoBonus } from '../../../economia/bonus';

export default function BoostTempo({ slot }) {
  const bonus = useBonus(slot);
  const [, setTique] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTique((n) => n + 1), 10000);
    return () => clearInterval(t);
  }, []);
  return resumoBonus(bonus).map((b) => (
    <span key={b.id} className="controls__boost" title={b.titulo}>{b.texto}</span>
  ));
}
