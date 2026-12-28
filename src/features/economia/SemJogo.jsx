import React, { useEffect, useState } from 'react';
import pokeball from '../../layout/TopBar/pokeball.svg';
import SettingsMenu from '../../layout/SettingsMenu/SettingsMenu';
import { APP_NAME } from '../../config';
import LivesConta from './LivesConta.jsx';
import './SemJogo.css';

const compacto = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 2 });
const num = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR'));
const hunt = (slug) => String(slug || '').split('_').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
const tempo = (ms) => { const m = Math.floor(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

export default function SemJogo({ onSair }) {
  const [contas, setContas] = useState([]);
  const [inicio] = useState(() => Date.now());
  useEffect(() => {
    const ler = async () => setContas((await window.farm?.status()) || []);
    ler();
    const t = setInterval(ler, 2000);
    return () => clearInterval(t);
  }, []);
  const diagnostico = () => window.pokemultidle?.copiarTexto(JSON.stringify(contas.map((c) => ({ tipos: c.tipos, ...c.diag })), null, 1));

  return (
    <main className="semjogo">
      <div className="semjogo__marca"><img src={pokeball} alt="" /><h1>{APP_NAME}</h1></div>
      <div className="semjogo__config"><SettingsMenu /></div>

      <div className={`semjogo__centro ${contas.length === 1 ? 'is-unica' : ''}`}>
      <header className="semjogo__topo">
        <div>
          <h2>Modo Sem jogo</h2>
          <span>{contas.length} conta(s) há {tempo(Date.now() - (contas[0]?.desde || inicio))}</span>
        </div>
        <div className="semjogo__acoes">
          <button type="button" onClick={() => window.farm?.esconder()} title="Esconde a janela. Para abrir de novo, clique no ícone perto do relógio.">
            Esconder o app
          </button>
          <button type="button" onClick={async () => { const r = await window.farm?.fecharApp(); if (r?.erro) window.alert(r.erro); }} title="Encerra o app e continua só no Node, numa janela de terminal. Para voltar, abra o app de novo.">
            Fechar o app
          </button>
          <button type="button" className="is-principal" onClick={onSair}>Voltar ao jogo</button>
        </div>
      </header>

      <section className={`semjogo__grade ${contas.length === 1 ? 'is-unica' : ''}`}>
        {contas.map((c) => (
          <article key={c.slot} className={`semjogo__card ${c.estado === 'farmando' ? 'is-on' : ''}`}>
            <div className="semjogo__nome"><i aria-hidden="true" /><b>{c.nome}</b><small>{c.estado}</small></div>
            <div className="semjogo__hunt">{hunt(c.hunt) || 'Sem hunt'}</div>

            <div className="semjogo__xps">
            <div className="semjogo__xp" title={c.xpH ? num(c.xpH) : 'Aguardando dados de XP'}>
              <b className={c.xpH ? '' : 'is-vazio'}>{c.xpH ? compacto.format(c.xpH) : 'Calculando…'}</b>
              <span>XP/h do Pokémon</span>
            </div>
            <div className="semjogo__xp is-direita" title={c.xpTreinadorH ? num(c.xpTreinadorH) : 'Aguardando dados de XP'}>
              <b className={c.xpTreinadorH ? '' : 'is-vazio'}>{c.xpTreinadorH ? compacto.format(c.xpTreinadorH) : 'Calculando…'}</b>
              <span>XP/h do treinador</span>
            </div>
            </div>

            <dl>
              <div><dt>Bolas</dt><dd>{num(c.pokebolas)}</dd></div>
              <div><dt>Poções</dt><dd>{num(c.pocoes)}</dd></div>
              <div><dt>Abates</dt><dd>{num(c.abates)}</dd></div>
              <div><dt>Capturas</dt><dd>{num(c.capturas)}</dd></div>
            </dl>
            {c.aviso && <p className="semjogo__aviso">{c.aviso}</p>}

            <LivesConta slot={c.slot} nome={c.nome} />
          </article>
        ))}
      </section>
      <button type="button" className="semjogo__diag" onClick={diagnostico}>Copiar diagnóstico</button>
      </div>
    </main>
  );
}
