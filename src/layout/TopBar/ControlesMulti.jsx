import React from 'react';

// Os quatro arranjos do Multi, na mesma ordem da barra do jogo: [x, y, largura, altura]
const ARRANJOS = [
  { title: 'Uma tela', r: [[1, 2, 12, 10]] },
  { title: 'Uma grande + três ao lado', r: [[1, 2, 8, 10], [10, 2, 3, 2.6], [10, 5.7, 3, 2.6], [10, 9.4, 3, 2.6]] },
  { title: 'Duas telas + miniaturas', r: [[1, 2, 5.5, 7], [7.5, 2, 5.5, 7], [1, 10, 5.5, 2], [7.5, 10, 5.5, 2]] },
  { title: 'Grade (2x2)', r: [[1.5, 1.5, 5, 5], [7.5, 1.5, 5, 5], [1.5, 7.5, 5, 5], [7.5, 7.5, 5, 5]] },
];

export default function ControlesMulti({ layout, economia, ecoLigada, abas, onClicar }) {
  return (
    <>
      <nav className="topbar__seg" aria-label="Layout do Multi">
        {ARRANJOS.map(({ title, r }, i) => (
          <button key={title} type="button" title={title} aria-label={title} onClick={() => onClicar(i)}
            className={`topbar__seg-btn topbar__seg-btn--icone ${layout === i ? 'is-active' : ''}`}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
              {r.map(([x, y, w, h]) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx="0.6" />)}
            </svg>
          </button>
        ))}
      </nav>
      {abas.length > 0 && (
        <nav className="topbar__seg" aria-label="Contas do Multi">
          {abas.map(({ nome, ativa }, i) => (
            <button key={nome} type="button" onClick={() => onClicar(`aba${i}`)}
              className={`topbar__seg-btn ${ativa ? 'is-active' : ''}`}>{nome}</button>
          ))}
        </nav>
      )}
      <span className="topbar__sep" aria-hidden="true" />
      {economia && <button type="button" className={`topbar__btn ${ecoLigada ? 'is-active' : ''}`} aria-pressed={ecoLigada} onClick={() => onClicar('economia')} title="Economia nas outras telas">Eco nas outras</button>}
      <button type="button" className="topbar__btn" onClick={() => onClicar('ajuda')} title="Ajuda do Multi">?</button>
      <span className="topbar__sep" aria-hidden="true" />
    </>
  );
}
