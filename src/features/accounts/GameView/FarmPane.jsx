import React, { useEffect, useMemo, useState } from 'react';
import { registrarEvento, useSniperConfig, registrarEnviador } from '../../sniper/sniperStore';
import { registrarEnviadorMercado, registrarMercado } from '../../mercado/mercadoStore';
import { registrarInventario, listarDoSocket } from '../../restock/inventarioStore';
import { atualizarParceirosKick } from '../../stream/adapters/kick';
import { atualizarParceirosTwitch } from '../../stream/adapters/twitch';
import { criarOnBuy } from '../../restock/utils/lojaSocket';
import useRestock from '../../restock/hooks/useRestock';
import useAutoRestock from '../../restock/hooks/useAutoRestock';
import RestockPanel from '../../restock/RestockPanel/RestockPanel';
import './FarmPane.css';

const num = (v) => (v == null ? '—' : Number(v).toLocaleString('pt-BR'));
const titulo = (t) => t.replace(/\b\w/g, (c) => c.toUpperCase());
// "wormadam_plant_cloak_sinnoh" -> "Wormadam Plant Cloak (Sinnoh)"
const cacada = (slug) => {
  if (!slug) return '—';
  const partes = slug.split('_');
  const regiao = /^(kanto|johto|hoenn|sinnoh|unova|kalos|alola|galar|paldea)$/.test(partes.at(-1)) && partes.length > 1 ? partes.pop() : '';
  return titulo(partes.join(' ')) + (regiao ? ` (${titulo(regiao)})` : '');
};
const contagem = (o) => Object.entries(o || {}).map(([k, n]) => `${k}: ${num(n)}`).join(', ') || 'nada ainda';

const COLUNAS = [['abates', 'Abates'], ['capturas', 'Capturas'], ['pokebolas', 'Pokébolas'], ['pocoes', 'Poções']];

// Manda as regras do sniper da conta para o processo principal (no jogo aberto quem faz isso é o GameView).
function SniperConta({ slot }) {
  const cfg = useSniperConfig(slot);
  useEffect(() => { window.farm?.sniper(slot, cfg); }, [slot, cfg]);
  useEffect(() => registrarEnviador(slot, (p) => window.farm?.jogo(slot, { ...p, tipo: 'loja' })), [slot]);
  useEffect(() => registrarEnviadorMercado(slot, (p) => window.farm?.jogo(slot, { ...p, tipo: 'mercado' })), [slot]);
  return <small>Sniper: {!cfg.enabled ? 'desligado' : cfg.dryRun === false ? 'comprando' : 'simulação'}</small>;
}

// Painel de estoque da conta, com compra direta pelo socket. Quem compra no automático é o electron/farm.js.
function Estoque({ slot, onClose }) {
  const onBuy = useMemo(() => criarOnBuy(slot), [slot]);
  const restock = useRestock({ onList: async () => listarDoSocket(slot) ?? [], onBuy });
  const auto = useAutoRestock({ itens: restock.itens, erro: restock.erro, carregar: restock.carregar, onBuy, chave: slot });
  useEffect(() => {
    const t = setInterval(() => {
      try { window.farm?.restock(slot, JSON.parse(localStorage.getItem(`pokemultidle-restock-auto-v1:${slot}`) || '{}')); } catch { }
    }, 2000);
    return () => clearInterval(t);
  }, [slot]);
  return <div className="farmpane__estoque"><RestockPanel restock={restock} auto={auto} onClose={onClose} /></div>;
}

// Tela única do modo "Sem jogo": o que cada conta fez e onde está caçando.
export default function FarmPane({ accounts, onSair }) {
  const [contas, setContas] = useState({});
  const [detalhes, setDetalhes] = useState(false);
  useEffect(() => window.farm?.aoStatus((s) => setContas((c) => ({ ...c, [s.slot]: s }))), []);
  useEffect(() => window.farm?.aoSniper(({ slot, ev }) => {
    registrarEvento(slot, ev);
    if (ev?.tipo === 'inventario') registrarInventario(slot, ev.dados);
    registrarMercado(slot, ev);
    if (ev?.tipo === 'kickParceiros') atualizarParceirosKick(ev.dados);
    if (ev?.tipo === 'twitchParceiros') atualizarParceirosTwitch(ev.dados);
  }), []);
  const [estoque, setEstoque] = useState(null);

  return (
    <div className="farmpane">
      <div className="farmpane__conteudo">
        <h2 className="farmpane__titulo">Sem jogo</h2>
        <div className="farmpane__tabela">
          <table>
            <thead>
              <tr><th>Conta</th><th>Caçando</th>{COLUNAS.map(([id, nome]) => <th key={id} className="farmpane__num">{nome}</th>)}</tr>
            </thead>
            {accounts.map(({ slot, name }) => {
              const s = contas[slot];
              return (
                <tbody key={slot}>
                  <tr>
                    <td>
                      <i className={`farmpane__ponto ${s?.estado === 'farmando' ? 'is-on' : ''}`} aria-hidden="true" />
                      <strong>{name}</strong>
                      <small>{s?.estado ?? 'aguardando'}</small>
                      <SniperConta slot={slot} />
                      <button type="button" className="farmpane__link" onClick={() => setEstoque((e) => (e === slot ? null : slot))}>Estoque</button>
                    </td>
                    <td>{cacada(s?.hunt)}</td>
                    {COLUNAS.map(([id]) => <td key={id} className="farmpane__num farmpane__valor">{num(s?.[id])}</td>)}
                  </tr>
                  {s?.aviso && <tr><td colSpan={6} className="farmpane__aviso">{s.aviso}</td></tr>}
                  {detalhes && (
                    <tr className="farmpane__detalhes">
                      <td colSpan={6}>
                        <p>Arremessos: {num(s?.arremessos ?? 0)}. Compras: {num(s?.compras ?? 0)}. Ouro: {num(s?.ouro)}. Pacotes de campo: {num(s?.campos ?? 0)}.</p>
                        <p>Mensagens recebidas: {contagem(s?.tipos)}</p>
                        <p>Eventos de batalha: {contagem(s?.eventos)}</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
          </table>
        </div>
        {estoque != null && <Estoque key={estoque} slot={estoque} onClose={() => setEstoque(null)} />}
        <div className="farmpane__acoes">
          <button type="button" aria-expanded={detalhes} onClick={() => setDetalhes((d) => !d)}>{detalhes ? 'Ocultar detalhes' : 'Detalhes'}</button>
          <button type="button" onClick={() => window.farm?.bandeja()}>Minimizar para a bandeja</button>
          <button type="button" className="farmpane__sair" onClick={onSair}>Sair do Sem jogo</button>
        </div>
      </div>
    </div>
  );
}
