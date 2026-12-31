import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { twitch } from '../stream/adapters/twitch';
import { kick } from '../stream/adapters/kick';
import StreamRecompensas from '../stream/StreamRecompensas/StreamRecompensas';
import TwitchPontos from '../stream/panels/TwitchPontosPanel/TwitchPontosPanel.jsx';
import KickPontos from '../stream/panels/KickPontosPanel/KickPontosPanel.jsx';
import { PLATAFORMAS_BONUS, formatarResta, tiposDoBonus } from './bonus.js';

const RECENTE_MS = 10 * 60 * 1000;
const PLATAFORMAS = [
  { id: 'twitch', loja: twitch, Painel: TwitchPontos },
  { id: 'kick', loja: kick, Painel: KickPontos },
];

// Canais que a conta está farmando: a Kick informa a lista; na Twitch vale quem deu pontos há pouco.
function useLives(loja, slot) {
  const saldos = loja.useSaldos(slot);
  const est = loja.useEstado(slot);
  const parc = loja.useParceiros();
  const temToken = loja.useTemToken(slot);
  const qtd = parc.lista.length;

  useEffect(() => {
    if (!temToken || !qtd) return undefined;
    loja.buscarPontos(slot);
    const t = setInterval(() => loja.buscarPontos(slot), 60000);
    return () => clearInterval(t);
  }, [loja, slot, temToken, qtd]);

  const ativos = new Set((est.ativos || []).map((c) => String(c).toLowerCase()));
  const porSlug = Object.fromEntries(Object.entries(saldos).map(([c, d]) => [c.toLowerCase(), d]));
  const canais = loja === kick
    ? [...ativos]
    : Object.keys(porSlug).filter((c) => est.estado === 'rodando' && Date.now() - (porSlug[c].tGanho || 0) < RECENTE_MS);
  const nomeDe = Object.fromEntries(parc.lista.map((p) => [p.slug, p.nome]));
  const lista = canais.map((slug) => ({ slug, nome: nomeDe[slug] || slug, dados: porSlug[slug] }));
  return Object.assign(lista, { estado: est.estado });
}

export default function LivesConta({ slot: slotFarm, nome, bonus }) {
  // O farm do Multi chama as contas de m1, m2…; os miners usam 1, 2…
  const slot = Number(String(slotFarm).replace(/^m/, ''));
  const lives = { twitch: useLives(twitch, slot), kick: useLives(kick, slot) };
  const [aberto, setAberto] = useState(null); // { p, live? }
  const fechar = () => setAberto(null);

  useEffect(() => {
    if (!aberto) return undefined;
    const onKey = (e) => e.key === 'Escape' && setAberto(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aberto]);

  return (
    <div className="lives">
      <div className="lives__topo">
      <h3>Lives farmando</h3>
      <div className="lives__todos">
        <button type="button" onClick={() => setAberto({ p: PLATAFORMAS[0] })}>Canais Twitch</button>
        <button type="button" onClick={() => setAberto({ p: PLATAFORMAS[1] })}>Canais Kick</button>
      </div>
      </div>
      <div className="lives__bonus">
        {PLATAFORMAS_BONUS.map((p) => {
          const info = bonus?.[p.id];
          const ativos = tiposDoBonus(info).filter((t) => t.resta > 0);
          let texto = 'aguardando o jogo';
          if (ativos.length) texto = `ativado (${ativos.map((t) => `${t.nome} ${formatarResta(t.resta)}`).join(', ')})`;
          else if (info?.vinculado === false) texto = 'conta não vinculada';
          else if (info) texto = 'desativado';
          return <span key={p.id} className={ativos.length ? 'is-on' : ''}>Bônus {p.nome}: {texto}</span>;
        })}
      </div>
      {PLATAFORMAS.filter((p) => lives[p.id].length === 0).map((p) => {
        const { estado } = lives[p.id];
        const nomeP = p.loja === kick ? 'Kick' : 'Twitch';
        let texto = `${nomeP}: miner parado`;
        if (estado === 'rodando') texto = `${nomeP}: miner funcionando, ainda não farmou`;
        else if (estado === 'iniciando') texto = `${nomeP}: miner iniciando…`;
        else if (estado === 'login') texto = `${nomeP}: aguardando login`;
        else if (estado === 'erro') texto = `${nomeP}: miner com erro`;
        return <p key={p.id} className={`lives__status ${estado === 'rodando' ? 'is-on' : ''}`}>{texto}</p>;
      })}
      <ul>
        {PLATAFORMAS.flatMap((p) => lives[p.id].map((l) => (
          <li key={`${p.id}:${l.slug}`} className={`lives__item lives__item--${p.id}`}>
            <div>
              <b title={l.nome}>{l.nome}</b>
              <span>{p.loja === kick ? 'Kick' : 'Twitch'}{l.dados ? `, ${l.dados.aprox ? `≈ ${l.dados.texto}` : Number(l.dados.pontos).toLocaleString('pt-BR')} pts` : ''}</span>
            </div>
            <button type="button" onClick={() => setAberto({ p, live: l })}>Resgatar</button>
          </li>
        )))}
      </ul>

      {aberto && createPortal(
        <div className="pontos-centro" onClick={(e) => e.target === e.currentTarget && fechar()}>
          {aberto.live ? (
            <div className="streampontos" role="dialog" aria-label="Recompensas">
              <Recompensas loja={aberto.p.loja} slot={slot} live={aberto.live} onClose={fechar} />
            </div>
          ) : <aberto.p.Painel slot={slot} nome={nome} onClose={fechar} />}
        </div>,
        document.body,
      )}
    </div>
  );
}

function Recompensas({ loja, slot, live, onClose }) {
  const saldos = loja.useSaldos(slot);
  const canal = Object.keys(saldos).find((c) => c.toLowerCase() === live.slug);
  return (
    <StreamRecompensas plataforma={loja} slot={slot} slug={live.slug} nome={live.nome}
      pontos={saldos[canal]?.pontos} onVoltar={onClose} onClose={onClose} />
  );
}
