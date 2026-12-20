import React, { useMemo, useState } from 'react';
import { useCatalogoItens } from '../../sniperStore';

const norm = (s) => String(s || '').toLowerCase().trim();

export default function ItemPicker({ nome, itemId, onChange }) {
  const catalogo = useCatalogoItens();
  const [aberto, setAberto] = useState(false);

  const sugestoes = useMemo(() => {
    const q = norm(nome);
    const lista = q ? catalogo.filter((i) => norm(i.name).includes(q) || String(i.id) === q) : catalogo;
    return lista.slice(0, 8);
  }, [catalogo, nome]);

  const digitar = (texto) => {
    const exato = catalogo.find((i) => norm(i.name) === norm(texto));
    onChange({ alvoNome: texto, alvoId: exato ? exato.id : null });
  };
  const escolher = (item) => {
    onChange({ alvoNome: item.name, alvoId: item.id });
    setAberto(false);
  };

  return (
    <div className="sniper__picker" style={{ flex: 1, minWidth: 0 }}>
      <input
        className="sniper__input sniper__picker-input"
        style={{ width: '100%', boxSizing: 'border-box' }}
        placeholder="Buscar item (ex.: Earth Stone)"
        value={nome || ''}
        onChange={(e) => digitar(e.target.value)}
        onFocus={() => setAberto(true)}
        onBlur={() => setAberto(false)}
        autoComplete="off"
      />
      {aberto && sugestoes.length > 0 && (
        <ul className="sniper__sugestoes" role="listbox">
          {sugestoes.map((i) => (
            <li
              key={i.id}
              role="option"
              aria-selected={i.id === itemId}
              className={`sniper__sugestao ${i.id === itemId ? 'is-on' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); escolher(i); }}
            >
              <span>{i.name}</span>
              <small>{i.cat} · #{i.id}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ItemStatus({ nome, itemId }) {
  const catalogo = useCatalogoItens();
  const escolhido = itemId ? catalogo.find((i) => i.id === itemId) : null;
  return (
    <div className={`sniper__resolvido ${itemId ? 'is-ok' : nome ? 'is-erro' : ''}`}>
      {itemId
        ? `✓ ${escolhido ? escolhido.name : 'Item'} · #${itemId}${escolhido && escolhido.cat ? ` · ${escolhido.cat}` : ''}`
        : nome ? '✗ Escolha um item da lista: o nome precisa ser exato.' : 'Digite para buscar na lista de itens.'}
    </div>
  );
}
