import React, { useCallback, useRef, useState } from 'react';
import useDismiss from '../../shared/hooks/useDismiss';
import './PaineisMenu.css';

// Menu "burger" com os painéis (Hunt, Sniper, RMT, Twitch, Kick).
// Só aparece em janelas estreitas: a regra de visibilidade (.topbar__burger) está no TopBar.css.
export default function PaineisMenu({ paineis }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const fechar = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, fechar);

  const algumAberto = paineis.some((p) => p.aberto);

  return (
    <div className="burger topbar__burger" ref={ref}>
      <button
        type="button"
        className={`topbar__btn burger__btn ${algumAberto ? 'is-active' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Painéis"
        title="Painéis: Hunt, Sniper, RMT, Twitch e Kick"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M2 3.5h10M2 7h10M2 10.5h10" />
        </svg>
      </button>

      {open && (
        <div className="burger__menu" role="menu">
          {paineis.map((p) => (
            <button
              key={p.id}
              type="button"
              role="menuitemcheckbox"
              aria-checked={!!p.aberto}
              className={`burger__item ${p.aberto ? 'is-active' : ''}`}
              title={p.titulo}
              onClick={() => { setOpen(false); p.onClick(); }}
            >
              {p.marca && <span className={`topbar__dot topbar__dot--${p.marca}`} aria-hidden="true" />}
              {p.nome}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
