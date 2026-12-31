import React, { useMemo, useState } from 'react';
import { evolucaoFinal } from '../evolucaoFinal';
import { BANDAS_NOTA, faixaNota, fmtDecimal } from '../mercadoUtils';

export const IVS = [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spAtk', 'SpA'], ['spDef', 'SpD'], ['speed', 'SPD']];

export function Nota({ nota }) {
  const n = Math.max(0, Math.min(10, Number(nota) || 0));
  const faixa = faixaNota(n);
  const frac = n >= 10 ? 1 : n - Math.floor(n);
  return (
    <span className="merc__nota" style={{ '--cor': BANDAS_NOTA[faixa] }} title={`Nota ${fmtDecimal(n)} de 10`}>
      <b>{fmtDecimal(n)}</b>
      <span className="merc__nota-bar" aria-hidden="true">
        {BANDAS_NOTA.map((cor, i) => (
          <i key={cor} style={i < faixa ? { background: cor } : i === faixa ? { background: `linear-gradient(90deg, ${cor} ${frac * 100}%, rgba(255,255,255,.12) ${frac * 100}%)` } : undefined} />
        ))}
      </span>
    </span>
  );
}

function GradeStats({ stats, total, nivel, treinador }) {
  const num = (v) => v.toLocaleString('pt-BR');
  return (
    <div className={total ? 'merc__evo-grade merc__evo-grade--total' : 'merc__evo-grade'}>
      {stats.map((s) => {
        // com só a forma atual e sem o nível do treinador não há o que comparar
        const temDica = total && (s.formas.length > 1 || treinador);
        return (
          <div key={s.chave} className={temDica ? 'merc__evo-stat merc__evo-stat--hov' : 'merc__evo-stat'} tabIndex={temDica ? 0 : undefined}>
            <i>{s.rot}</i>
            <b>{num(s.valor)}</b>
            {temDica && (
              <div className={treinador ? 'merc__evo-dica merc__evo-dica--dupla' : 'merc__evo-dica'} role="tooltip">
                <div className="merc__evo-dica-linha merc__evo-dica-topo">
                  <span>{s.rot}</span>
                  <span>Nv {num(nivel)}</span>
                  {treinador && <span>Treinador {num(treinador)}</span>}
                </div>
                {s.formas.map((m) => (
                  <div key={m.nome} className={m.mega ? 'merc__evo-dica-linha merc__evo-dica-linha--mega' : 'merc__evo-dica-linha'} title={m.nome}>
                    <span>{m.curto}</span>
                    <b>{num(m.valor)}</b>
                    {treinador && <b>{num(m.valorTreinador)}</b>}
                  </div>
                ))}
                {!treinador && <small>Nível do treinador ainda não lido</small>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Nota prevista: a fórmula do jogo aplicada na forma de destino.
function NotaPrevista({ nota, atual }) {
  if (nota == null || !(Number(nota) > 0)) return null;
  return (
    <span className="merc__evo-nota" style={{ '--cor': BANDAS_NOTA[faixaNota(nota)] }} title={atual ? 'Nota atual' : 'Nota prevista nesta forma'}>
      Nota {fmtDecimal(nota)}
    </span>
  );
}

// Alcance e passiva no PvP. Passando o mouse na passiva aparece a descrição completa.
function InfoPvp({ pvp }) {
  const { alcance, passiva } = pvp;
  return (
    <div className="merc__pvp">
      {alcance > 0 && <span className="merc__pvp-chip">{alcance > 1 ? `🏹 Alcance ${alcance}` : '🗡️ Corpo a corpo'}</span>}
      {passiva && (
        <span className="merc__pvp-chip merc__pvp-chip--passiva" title={passiva.texto}>
          <b>{passiva.icone} {passiva.nome}</b> {passiva.curto}
        </span>
      )}
    </div>
  );
}

// Alcance e passiva na linha da lista: só da forma de agora (evoluções e Megas ficam no popup).
export function PvpLinha({ f }) {
  const evo = evolucaoFinal(f);
  if (!evo) return null;
  const { alcance, passiva } = evo.atual?.pvp ?? evo.pvp;
  return (
    <span className="merc__pvp-chip merc__pvp-chip--linha" title={passiva?.texto}>
      {alcance > 1 ? `🏹 Alcance ${alcance}` : '🗡️ Corpo a corpo'}
      {passiva && ` · ${passiva.icone} ${passiva.nome}`}
    </span>
  );
}

// Um bloco só para as Megas; com duas (Charizard, Mewtwo), os botões trocam entre elas.
function BlocoMega({ megas, largo }) {
  const [escolhida, setEscolhida] = useState(0);
  const m = megas[escolhida] ?? megas[0];
  if (!m) return null;
  return (
    <div className={largo ? 'merc__evo merc__evo--mega-unica' : 'merc__evo'}>
      <div className="merc__evo-topo">
        <span className="merc__evo-titulo merc__evo-titulo--mega">{m.nome}</span>
        <NotaPrevista nota={m.nota} />
        {megas.length > 1 && (
          <div className="merc__mega-troca" role="group" aria-label="Escolher a Mega">
            {megas.map((x, i) => (
              <button key={x.nome} type="button" className={x === m ? 'on' : ''} aria-pressed={x === m} onClick={() => setEscolhida(i)}>
                {x.nome}
              </button>
            ))}
          </div>
        )}
      </div>
      <GradeStats stats={m.stats} />
      <InfoPvp pvp={m.pvp} />
    </div>
  );
}

function EvoFinal({ f, nivelTreinador }) {
  const evo = useMemo(() => evolucaoFinal(f, nivelTreinador), [f, nivelTreinador]);
  if (!evo) return null;
  return (
    <div className="merc__evo-blocos">
      {evo.atuais && (
        <div className="merc__evo merc__evo--total">
          <div className="merc__evo-topo">
            <span className="merc__evo-titulo">Stats total</span>
            <small title="Stats reais do Pokémon no nível atual">Nv {evo.nivel.toLocaleString('pt-BR')}</small>
          </div>
          <GradeStats stats={evo.atuais} total nivel={evo.nivel} treinador={evo.treinador} />
        </div>
      )}
      {evo.atual && (
        <div className="merc__evo merc__evo--total">
          <div className="merc__evo-topo">
            <span className="merc__evo-titulo">Stat base atual: {evo.atual.nome}</span>
            <NotaPrevista nota={evo.atual.nota} atual />
          </div>
          <GradeStats stats={evo.atual.stats} />
          <InfoPvp pvp={evo.atual.pvp} />
        </div>
      )}
      <div className="merc__evo">
        <div className="merc__evo-topo">
          <span className="merc__evo-titulo">{evo.jaFinal ? 'Stat base atual' : `Stat base final: ${evo.nomeFinal}`}</span>
          {!evo.jaFinal && <small title="Caminho de evolução">{evo.caminho.join(' → ')}</small>}
          <NotaPrevista nota={evo.notaFinal} atual={evo.jaFinal} />
        </div>
        <GradeStats stats={evo.stats} />
        <InfoPvp pvp={evo.pvp} />
        {evo.outrasFinais.length > 0 && (
          <div className="merc__evo-topo">
            <small>Outras evoluções: {evo.outrasFinais.map((o) => `${o.nome} ${fmtDecimal(o.nota)}`).join(' · ')}</small>
          </div>
        )}
      </div>
      <BlocoMega megas={evo.megas} largo={Boolean(evo.atuais) && !evo.atual} />
    </div>
  );
}

// Caixas de potência, qualidade e IV somado, com as cores de raridade do jogo: cinza, verde, azul, roxo e dourado (faixa 0 a 4).
// Qualidade: cortes tirados das fichas do jogo (Q 1,095 cinza; 1,103 verde; 1,308 azul; 1,533 roxo; 1,711 dourado; 1,269 e 1,479 não passam para a faixa de cima).
// IV somado: 98 cinza; 99 verde; 133 verde / 136 azul; 160 azul / 169 roxo. O corte do dourado (IV) não apareceu nos prints, ajuste aqui se precisar.
const CORTES_QUALIDADE = [1.1, 1.3, 1.5, 1.7];
const CORTES_IV = [99, 135, 164, 180];
const faixaPorCortes = (valor, cortes) => cortes.filter((c) => valor >= c).length;
const faixaPotencia = (p) => Math.max(0, Math.min(4, Math.round(Number(p)) - 1));

function CaixaStat({ rotulo, faixa, children }) {
  return (
    <div className={`merc__caixa merc__caixa--f${faixa}`}>
      <i>{rotulo}</i>
      <b>{children}</b>
    </div>
  );
}

export default function FichaPokemon({ f, nivelTreinador }) {
  if (!f) return null;
  return (
    <div className="merc__ficha">
      <div className="merc__ficha-linha">
        {f.nivel != null && <span className="merc__chip">Nv {Number(f.nivel).toLocaleString('pt-BR')}</span>}
        {f.nota != null && <Nota nota={f.nota} />}
        {f.tipos?.length > 0 && (
          <span className="merc__tipos">
            {f.tipos.map((t) => <span key={t} className={`merc__tipo merc__tipo--${t.toLowerCase()}`}>{t}</span>)}
          </span>
        )}
      </div>
      {(f.pot != null || f.quality != null || f.ivTotal != null) && (
        <div className="merc__ficha-caixas">
          {f.pot != null && <CaixaStat rotulo="Potência" faixa={faixaPotencia(f.pot)}>P{f.pot}</CaixaStat>}
          {f.quality != null && <CaixaStat rotulo="Qualidade" faixa={faixaPorCortes(Number(f.quality), CORTES_QUALIDADE)}>{fmtDecimal(f.quality)}</CaixaStat>}
          {f.ivTotal != null && <CaixaStat rotulo="IV somado" faixa={faixaPorCortes(Number(f.ivTotal), CORTES_IV)}>{f.ivTotal}<small>/192</small></CaixaStat>}
        </div>
      )}
      {f.ivs?.length > 0 && (
        <div className="merc__ficha-ivs">
          {f.ivs.map(([rot, v]) => (
            <span key={rot} className={Number(v) < 16 ? 'merc__iv merc__iv--baixo' : 'merc__iv merc__iv--alto'}><i>{rot}</i><b className="merc__iv-n">{v}</b></span>
          ))}
        </div>
      )}
      <EvoFinal f={f} nivelTreinador={nivelTreinador} />
    </div>
  );
}