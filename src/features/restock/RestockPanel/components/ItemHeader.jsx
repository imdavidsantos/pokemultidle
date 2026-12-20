import React, { useEffect, useState } from 'react';
import { urlIcone } from '../../utils/loja';
import './ItemHeader.css';

function ItemIcon({ item }) {
  const src = urlIcone(item);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => { setFalhou(false); }, [src]);

  if (falhou) return <span className="restock__ico restock__ico--vazio" aria-hidden="true" />;

  return (
    <img
      className="restock__ico"
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => {
        console.warn('Ícone não encontrado:', src);
        setFalhou(true);
      }}
    />
  );
}

export default function ItemHeader({ item }) {
  return (
    <div className="restock__topo">
      <ItemIcon item={item} />
      <div className="restock__nome" title={item.nome}>{item.nome}</div>
    </div>
  );
}
