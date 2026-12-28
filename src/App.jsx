import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useTwitchAutoStart } from './features/stream/adapters/twitch';
import { useKickAutoStart } from './features/stream/adapters/kick';
import AccountPane from './features/accounts/AccountPane/AccountPane.jsx';
import EmptySlot from './layout/EmptySlot/EmptySlot.jsx';
import TopBar from './layout/TopBar/TopBar.jsx';
import useAccounts from './features/accounts/useAccounts';
import useEconomia from './features/economia/useEconomia';
import MultiView from './features/multi/MultiView.jsx';
import EconomiaOverlay from './features/economia/EconomiaOverlay.jsx';
import SemJogo from './features/economia/SemJogo.jsx';
import { MAX_ACCOUNTS } from './config';
import { slotMulti } from './features/multi/rmtMulti';
import './App.css';

const TwitchPontos = lazy(() => import('./features/stream/panels/TwitchPontosPanel/TwitchPontosPanel.jsx'));
const KickPontos = lazy(() => import('./features/stream/panels/KickPontosPanel/KickPontosPanel.jsx'));
const ValePanel = lazy(() => import('./features/vale/ValePanel.jsx'));
const TwitchPanel = lazy(() => import('./features/stream/panels/TwitchPanel/TwitchPanel.jsx'));
const KickPanel = lazy(() => import('./features/stream/panels/KickPanel/KickPanel.jsx'));
const MercadoPanel = lazy(() => import('./features/mercado/MercadoPanel/MercadoPanel.jsx'));
const HuntSim = lazy(() => import('./features/hunt/HuntSim/HuntSim.jsx'));

const CHAVE_MODO = 'pokemultidle-modo-v1';
const lerModo = () => { try { return localStorage.getItem(CHAVE_MODO) === 'multi' ? 'multi' : 'contas'; } catch { return 'contas'; } };

export default function App() {
  const { accounts, focusedSlot, layout, addAccount, removeAccount, updateAccount, setFocus, setLayout } = useAccounts();
  useTwitchAutoStart(accounts);
  useKickAutoStart(accounts);
  const [modo, setModo] = useState(lerModo);
  const multi = modo === 'multi';
  const multiRef = useRef(null);
  const [pontos, setPontos] = useState(null);
  const [barraMulti, setBarraMulti] = useState(null);
  useEffect(() => { try { localStorage.setItem(CHAVE_MODO, modo); } catch { /* sem armazenamento */ } }, [modo]);
  const [huntOpen, setHuntOpen] = useState(false);
  const [twitchOpen, setTwitchOpen] = useState(false);
  const [kickOpen, setKickOpen] = useState(false);
  const [rmtOpen, setRmtOpen] = useState(false);
  useEffect(() => { if (!multi) setPontos(null); }, [multi]);
  useEffect(() => {
    if (!pontos) return undefined;
    const onKey = (e) => e.key === 'Escape' && setPontos(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pontos]);
  const contasMulti = (barraMulti?.quadros ?? []).map((q) => ({ slot: slotMulti(q.n), name: q.nome || `Conta ${q.n}` }));
  const [telas, setTelas] = useState(Math.min(4, MAX_ACCOUNTS));
  const { eco, setEco, carregando, cancelar } = useEconomia();
  const economia = eco === 'on' || eco === 'ultra';

  useEffect(() => { if (economia) setHuntOpen(false); }, [economia]);
  const semJogo = eco === 'farm';
  useEffect(() => { if (semJogo) { setHuntOpen(false); setRmtOpen(false); setTwitchOpen(false); setKickOpen(false); setPontos(null); } }, [semJogo]);

  const focusing = focusedSlot !== null && accounts.some((a) => a.slot === focusedSlot);
  const count = accounts.length;
  const colunas = layout === 'colunas';

  const layoutSlots = accounts.slice(0, telas);
  const visibleSlots = economia ? [] : focusing ? [accounts.find((a) => a.slot === focusedSlot)] : layoutSlots;
  const visibleCount = visibleSlots.length;

  const isVisible = (slot) => visibleSlots.some((a) => a.slot === slot);
  const showEmptySlot = !economia && !focusing && visibleCount < telas && count < MAX_ACCOUNTS;

  const totalTiles = visibleCount + (showEmptySlot ? 1 : 0);
  const cols = colunas ? totalTiles : (totalTiles === 1 ? 1 : 2);
  const rows = colunas ? 1 : (totalTiles <= 2 ? 1 : 2);

  useEffect(() => {
    if (!focusing) return undefined;
    const onKey = (e) => e.key === 'Escape' && setFocus(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusing, setFocus]);

  const chooseLayout = (next) => {
    setLayout(next);
    setFocus(null);
  };

  const chooseTelas = (n) => {
    setTelas(n);
    setFocus(null);
  };

  return (
    <div className="app">
      {!semJogo && <TopBar
        modo={modo}
        barraMulti={barraMulti}
        onMulti={(id) => multiRef.current?.clicar(id)}
        onModo={(m) => { setModo(m); setFocus(null); }}
        accounts={accounts}
        layout={layout}
        focusedSlot={focusing ? focusedSlot : null}
        onLayout={chooseLayout}
        telas={telas}
        onTelas={chooseTelas}
        onAdd={addAccount}
        eco={eco}
        onEco={setEco}
        huntOpen={huntOpen}
        onToggleHunt={() => { setHuntOpen((o) => !o); setRmtOpen(false); }}
        rmtOpen={rmtOpen}
        onToggleRmt={() => { setRmtOpen((v) => !v); setHuntOpen(false); setTwitchOpen(false); setKickOpen(false); }}
        twitchOpen={twitchOpen}
        onToggleTwitch={() => { setTwitchOpen((v) => !v); setHuntOpen(false); setKickOpen(false); setRmtOpen(false); }}
        kickOpen={kickOpen}
        onToggleKick={() => { setKickOpen((v) => !v); setHuntOpen(false); setTwitchOpen(false); setRmtOpen(false); }}
      />}

      {semJogo ? <SemJogo onSair={() => setEco('off')} /> : multi ? <MultiView ref={multiRef} onPainel={(tipo, slot) => setPontos({ tipo, slot })} eco={eco} onBarra={setBarraMulti} rmt={rmtOpen} /> : (
        <main
          className="app__grid"
          style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}
        >
          {accounts.map((account) => (
            <AccountPane
              key={account.slot}
              account={account}
              hidden={!isVisible(account.slot)}
              economia={economia}
              leve={eco === 'leve'}
              focused={focusing && focusedSlot === account.slot}
              canRemove={count > 1}
              onChange={(patch) => updateAccount(account.slot, patch)}
              onToggleFocus={() => setFocus(focusing && focusedSlot === account.slot ? null : account.slot)}
              onRemove={() => removeAccount(account.slot)}
            />
          ))}
          {showEmptySlot && (
            <EmptySlot
              onAdd={addAccount}
              style={!colunas && totalTiles === 3 ? { gridColumn: '1 / -1' } : undefined}
            />
          )}
        </main>
      )}
      <Suspense fallback={null}>
        {multi && pontos && (() => {
          const Painel = pontos.tipo === 'twitch' ? TwitchPontos : KickPontos;
          const nome = barraMulti?.quadros?.find((q) => q.n === pontos.slot)?.nome || `Conta ${pontos.slot}`;
          return (
            <div className="pontos-centro" onClick={(e) => e.target === e.currentTarget && setPontos(null)}>
              <Painel key={`${pontos.tipo}${pontos.slot}`} slot={pontos.slot} nome={nome} onClose={() => setPontos(null)} />
            </div>
          );
        })()}
        {huntOpen && <HuntSim onClose={() => setHuntOpen(false)} />}
        {rmtOpen && <MercadoPanel key={modo} accounts={multi ? contasMulti : accounts} onClose={() => setRmtOpen(false)} />}
        {twitchOpen && <TwitchPanel accounts={accounts} onClose={() => setTwitchOpen(false)} />}
        {kickOpen && <KickPanel accounts={accounts} onClose={() => setKickOpen(false)} />}
      </Suspense>
      {carregando && (
        <div className="carregando" role="status">
          <i aria-hidden="true" />
          <b>Entrando no modo Sem jogo</b>
          <span>{carregando}</span>
          <small>Pode levar alguns segundos.</small>
          <button type="button" onClick={cancelar}>Cancelar</button>
        </div>
      )}
      {economia && <EconomiaOverlay modo={eco} onSair={() => setEco('off')} />}
    </div>
  );
}