import React from 'react';
import {
  OPCOES_HORAS, OPCOES_LIMITE_MB, definirRecargaAuto,
  formatarCpu, formatarMb, nivelUso, useRecargaAuto, useUsoContas,
} from '../../features/accounts/recargaAuto';
import './RecargaAutoMenu.css';

function Interruptor({ marcado, onChange, rotulo }) {
  return (
    <label className="sw">
      <input type="checkbox" checked={marcado} onChange={(e) => onChange(e.target.checked)} aria-label={rotulo} />
      <span className="sw__trilho" />
    </label>
  );
}

// Seção "Recarga automática" do menu de configurações: liga/desliga, intervalo, limite de memória
// e o consumo de cada conta agora (a barra mostra quanto falta para o limite).
export default function RecargaAutoMenu() {
  const cfg = useRecargaAuto();
  const uso = useUsoContas();
  const contas = Object.keys(uso).sort();

  return (
    <section className="recarga">
      <div className="recarga__topo">
        <div>
          <div className="recarga__titulo">Recarga automática</div>
          <div className="recarga__sub">Recarrega o jogo da conta para liberar memória.</div>
        </div>
        <Interruptor marcado={cfg.ativo} onChange={(ativo) => definirRecargaAuto({ ativo })} rotulo="Recarregar os jogos automaticamente" />
      </div>

      <div className={`recarga__campos ${cfg.ativo ? '' : 'is-off'}`}>
        <label className="recarga__campo">
          <span>A cada</span>
          <select value={cfg.horas} disabled={!cfg.ativo} onChange={(e) => definirRecargaAuto({ horas: Number(e.target.value) })}>
            {OPCOES_HORAS.map((h) => <option key={h} value={h}>{h} horas</option>)}
          </select>
        </label>
        <label className="recarga__campo">
          <span>Ou acima de (por conta)</span>
          <select value={cfg.limiteMb} disabled={!cfg.ativo} onChange={(e) => definirRecargaAuto({ limiteMb: Number(e.target.value) })}>
            {OPCOES_LIMITE_MB.map((mb) => <option key={mb} value={mb}>{formatarMb(mb)}</option>)}
          </select>
        </label>
      </div>

      <div className="recarga__lista-titulo">Consumo agora</div>
      {contas.length ? (
        <ul className="recarga__lista">
          {contas.map((slot) => {
            const u = uso[slot];
            const pct = Math.min(100, Math.round((u.mb / cfg.limiteMb) * 100));
            return (
              <li key={slot} className="recarga__conta" title={`${u.mb} MB de RAM${u.cpu == null ? '' : ` · CPU ${formatarCpu(u.cpu)} do PC`}`}>
                <span className="recarga__nome">Conta {slot}</span>
                <span className="recarga__barra"><i className={`is-${nivelUso(u.mb, cfg.limiteMb)}`} style={{ width: `${pct}%` }} /></span>
                <span className="recarga__valor">{formatarMb(u.mb)}{u.cpu == null ? '' : ` · ${formatarCpu(u.cpu)}`}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="recarga__vazio">Aguardando a primeira medição (alguns segundos)…</div>
      )}

      <div className="recarga__linha">
        <span>Mostrar RAM/CPU nas contas e no topo do app</span>
        <Interruptor marcado={cfg.mostrarUso} onChange={(mostrarUso) => definirRecargaAuto({ mostrarUso })} rotulo="Mostrar RAM e CPU nas contas e no topo do app" />
      </div>
    </section>
  );
}
