import React, { useCallback, useRef, useState } from 'react';
import useDismiss from '../../shared/hooks/useDismiss';
import './EcoMenu.css';

const OPCOES = [
  { id: 'off', nome: 'Off', desc: 'Tudo normal' },
  { id: 'leve', nome: 'Leve', desc: 'Liga o modo ultra economia do jogo em todas as contas' },
  { id: 'on', nome: 'Ligado', desc: 'Esconde as telas e limita a 5 fps' },
  { id: 'ultra', nome: 'Ultra', desc: 'Também oculta a janela (volta pela bandeja)' },
  { id: 'farm', nome: 'Sem jogo', desc: 'Fecha os jogos e mantém as automações' },
  { id: 'minimo', nome: 'Gasto mínimo', desc: 'Fecha o app: só farm, Pokébola e reabastecimento' },
];

export default function EcoMenu({ eco, onEco }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const fechar = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, fechar);

  const escolher = (id) => {
    setOpen(false);
    onEco(id);
  };

  return (
    <div className="eco" ref={ref}>
      <button
        type="button"
        className={`topbar__btn ${eco !== 'off' ? 'is-active' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Modo economia: poupa CPU/GPU escondendo as telas"
      >
        Eco
      </button>

      {open && (
        <div className="eco__menu" role="menu">
          {OPCOES.map(({ id, nome, desc }) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={eco === id}
              className={`eco__item ${eco === id ? 'is-active' : ''}`}
              onClick={() => escolher(id)}
            >
              <span className="eco__nome">{nome}</span>
              <span className="eco__desc">{desc}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
