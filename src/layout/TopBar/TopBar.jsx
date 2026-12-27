import React from 'react';
import { APP_NAME } from '../../config';
import './TopBar.css';
import pokeball from './pokeball.svg';
import SettingsMenu from '../SettingsMenu/SettingsMenu';
import EcoMenu from './EcoMenu.jsx';
import PaineisMenu from './PaineisMenu.jsx';
import ConsumoGeral from './ConsumoGeral.jsx';
import ControlesMulti from './ControlesMulti.jsx';

const IconeGrade = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
    <rect x="1.5" y="1.5" width="5" height="5" rx="1" />
    <rect x="7.5" y="1.5" width="5" height="5" rx="1" />
    <rect x="1.5" y="7.5" width="5" height="5" rx="1" />
    <rect x="7.5" y="7.5" width="5" height="5" rx="1" />
  </svg>
);

const IconeColunas = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
    <rect x="1" y="1.5" width="2.1" height="11" rx="0.8" />
    <rect x="4.3" y="1.5" width="2.1" height="11" rx="0.8" />
    <rect x="7.6" y="1.5" width="2.1" height="11" rx="0.8" />
    <rect x="10.9" y="1.5" width="2.1" height="11" rx="0.8" />
  </svg>
);

const LAYOUTS = [
  { id: '2x2', Icone: IconeGrade, title: 'Grade (2x2)' },
  { id: 'colunas', Icone: IconeColunas, title: 'Colunas (todas lado a lado)' },
];

const QTD_TELAS = [2, 3, 4];

function BotaoPainel({ aberto, onClick, titulo, children, marca }) {
  return (
    <button
      type="button"
      className={`topbar__btn ${aberto ? 'is-active' : ''}`}
      onClick={onClick}
      aria-pressed={!!aberto}
      title={titulo}
    >
      {marca && <span className={`topbar__dot topbar__dot--${marca}`} aria-hidden="true" />}
      {children}
    </button>
  );
}

const MODOS = [
  { id: 'contas', nome: 'Contas', title: 'Contas lado a lado' },
  { id: 'multi', nome: 'Multi', title: 'Modo Multi do jogo (pokeidle.io/multi)' },
];

export default function TopBar({
  modo, onModo,
  barraMulti, onMulti,
  layout, focusedSlot, onLayout,
  telas, onTelas,
  huntOpen, onToggleHunt,
  rmtOpen, onToggleRmt,
  twitchOpen, onToggleTwitch,
  kickOpen, onToggleKick,
  eco, onEco,
}) {
  const layoutAtual = layout === 'colunas' ? 'colunas' : '2x2';

  const paineis = [
    { id: 'hunt', nome: 'Hunt', aberto: huntOpen, onClick: onToggleHunt, titulo: 'Abrir o simulador de hunt' },
    ...(modo === 'contas' ? [{ id: 'rmt', nome: 'RMT', aberto: rmtOpen, onClick: onToggleRmt, titulo: 'RMT: consultar o mercado da comunidade' }] : []),
    { id: 'twitch', nome: 'Twitch', aberto: twitchOpen, onClick: onToggleTwitch, marca: 'twitch', titulo: 'Configuração miner da twitch' },
    { id: 'kick', nome: 'Kick', aberto: kickOpen, onClick: onToggleKick, marca: 'kick', titulo: 'Configuração miner da kick' },
  ];

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <img className="topbar__logo" src={pokeball} alt="" />
        <h1 className="topbar__title">{APP_NAME}</h1>
        <ConsumoGeral eco={eco} />
      </div>

      <nav className="topbar__seg" aria-label="Modo">
        {MODOS.map(({ id, nome, title }) => (
          <button
            key={id}
            type="button"
            className={`topbar__seg-btn ${modo === id ? 'is-active' : ''}`}
            onClick={() => onModo(id)}
            aria-pressed={modo === id}
            title={title}
          >
            {nome}
          </button>
        ))}
      </nav>

      <div className="topbar__direita">
        {modo === 'multi' && barraMulti && <ControlesMulti {...barraMulti} onClicar={onMulti} />}
        {modo === 'contas' && (
          <>
            <nav className="topbar__seg" aria-label="Layout das telas">
              {LAYOUTS.map(({ id, Icone, title }) => (
                <button
                  key={id}
                  type="button"
                  className={`topbar__seg-btn topbar__seg-btn--icone ${focusedSlot === null && layoutAtual === id ? 'is-active' : ''}`}
                  onClick={() => onLayout(id)}
                  title={title}
                  aria-label={title}
                >
                  <Icone />
                </button>
              ))}
            </nav>

            <nav className="topbar__seg" aria-label="Quantidade de telas">
              {QTD_TELAS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`topbar__seg-btn ${focusedSlot === null && telas === n ? 'is-active' : ''}`}
                  onClick={() => onTelas(n)}
                  title={`Mostrar ${n} telas`}
                >
                  {n}
                </button>
              ))}
            </nav>

            <span className="topbar__sep" aria-hidden="true" />
          </>
        )}

        <EcoMenu eco={eco} onEco={onEco} />
        <span className="topbar__sep" aria-hidden="true" />

        <div className="topbar__paineis">
          {paineis.map((p) => (
            <BotaoPainel key={p.id} aberto={p.aberto} onClick={p.onClick} marca={p.marca} titulo={p.titulo}>{p.nome}</BotaoPainel>
          ))}
        </div>
        <PaineisMenu paineis={paineis} />

        <span className="topbar__sep" aria-hidden="true" />
        <SettingsMenu />
      </div>
    </header>
  );
}
