import React, { useEffect, useState } from 'react';
import { editarAnuncio, pedirMeusAnuncios, removerAnuncio } from '../mercadoStore';
import { ehPokemonAnuncio, fmtPreco, taxaDoAnuncio, textoLiberacao } from '../mercadoUtils';
import ConfirmarAnuncio from '../ConfirmarAnuncio';
import '../../../shared/components/ConfirmDialog/ConfirmDialog.css';

const ehGema = (m) => ['orb', 'orbs', 'gemas', 'gema', 'gems'].includes(String(m || '').toLowerCase());
const Ouro = () => <span className="merc__moeda merc__moeda--ouro" aria-label="ouro" />;
const Gema = () => <span className="merc__moeda merc__moeda--gema" aria-label="gemas" />;
const Moeda = ({ gema }) => (gema ? <Gema /> : <Ouro />);
const inteiro = (v) => Math.floor(Number(String(v).replace(/\D/g, ''))) || 0;
const pt = (n) => Number(n).toLocaleString('pt-BR');

// Popup que abre ao clicar num dos MEUS anúncios: mostra o anúncio e deixa editar ou remover.
// Na edição o usuário marca o que quer mudar (preço, quantidade, moeda) e só esses campos aparecem.
export default function MeuAnuncioPopup({ anuncio, nome, slot, contaNome, agora, situacao, onFechar }) {
  const gemaAtual = ehGema(anuncio.moeda);
  const precoAtual = Math.floor(Number(anuncio.preco) || 0);
  const qtdAtual = Math.max(1, Math.floor(Number(anuncio.qtd) || 1));
  const pokemon = ehPokemonAnuncio(anuncio);
  const tipo = pokemon ? 'pokemon' : 'item';

  const [vista, setVista] = useState('ver');                 // 'ver' | 'editar'
  const [mudar, setMudar] = useState({ preco: false, moeda: false });
  const [precoNovo, setPrecoNovo] = useState(String(precoAtual));
  const [moedaNova, setMoedaNova] = useState(gemaAtual ? 'gold' : 'orb');   // só vale se "moeda" estiver marcada
  const [confirmando, setConfirmando] = useState(false);     // confirmação de remover
  const [confirmandoEdicao, setConfirmandoEdicao] = useState(false);   // confirmação de salvar a edição
  const [msg, setMsg] = useState(null);                      // { tipo: 'ok' | 'erro' | 'espera', texto }
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    // captura o Esc antes do painel RMT: fecha primeiro a confirmação, depois a edição, depois o popup
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (confirmandoEdicao) return;   // a própria confirmação fecha com o Esc
      if (confirmando) setConfirmando(false); else if (vista === 'editar') setVista('ver'); else onFechar();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onFechar, confirmando, confirmandoEdicao, vista]);

  const total = (preco, qtd) => preco * qtd;
  const bruto = total(precoAtual, qtdAtual);
  const { pct, taxa } = taxaDoAnuncio(anuncio, bruto, gemaAtual);
  const lib = textoLiberacao(anuncio.compravelEm, agora);

  // valores finais da edição (o que não foi marcado fica como está)
  const novoPreco = mudar.preco ? inteiro(precoNovo) : precoAtual;
  const novaQtd = qtdAtual;   // o jogo só deixa editar preço e moeda
  const novaGema = mudar.moeda ? moedaNova === 'orb' : gemaAtual;
  const novoBruto = total(novoPreco, novaQtd);
  const novaTaxa = taxaDoAnuncio(anuncio, novoBruto, novaGema);
  const algumaMudanca = mudar.preco || mudar.moeda;
  const valido = algumaMudanca && novoPreco > 0 && (novoPreco !== precoAtual || novaGema !== gemaAtual);

  const marcar = (k) => { setMudar((m) => ({ ...m, [k]: !m[k] })); setMsg(null); };

  const remover = () => {
    setConfirmando(false);
    setOcupado(true);
    setMsg({ tipo: 'espera', texto: 'Removendo…' });
    removerAnuncio(slot, { id: anuncio.id, nome, tipo })
      .then(() => { pedirMeusAnuncios(slot); onFechar(); })
      .catch((err) => setMsg({ tipo: 'erro', texto: `Não removeu. ${err.message}` }))
      .finally(() => setOcupado(false));
  };

  const salvar = () => {
    if (!valido) return;
    setConfirmandoEdicao(false);
    setOcupado(true);
    setMsg({ tipo: 'espera', texto: 'Enviando a alteração…' });
    editarAnuncio(slot, {
      id: anuncio.id, nome, tipo,
      preco: novoPreco, moeda: novaGema ? 'orb' : 'gold',
      mudou: Object.keys(mudar).filter((k) => mudar[k]),
    })
      .then(() => {
        pedirMeusAnuncios(slot);
        setMsg({ tipo: 'ok', texto: 'Alteração enviada. Atualizando a lista…' });
        setMudar({ preco: false, moeda: false });
        setVista('ver');
      })
      .catch((err) => setMsg({ tipo: 'erro', texto: `Não editou. ${err.message}` }))
      .finally(() => setOcupado(false));
  };

  return (
    <>
      <div className="merc__menu-fundo" onClick={onFechar} aria-hidden="true" />
      <div className="merc__menu merc__meu-popup" role="dialog" aria-label={`Meu anúncio: ${nome}`}>
        <div className="merc__menu-topo">
          <div>
            <b>{nome}</b>
            <div className="merc__menu-sub">{contaNome ? `Anúncio da ${contaNome}` : 'Meu anúncio'}{pokemon ? ' · Pokémon' : ' · Item'}</div>
          </div>
          <button className="sniper__fechar" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>

        {/* o anúncio */}
        <section className="merc__meu-info" aria-label="Dados do anúncio">
          <div><span>Quantidade</span><b>{pt(qtdAtual)}</b></div>
          <div><span>Preço{qtdAtual > 1 ? ' por unidade' : ''}</span><b><Moeda gema={gemaAtual} />{fmtPreco(precoAtual, gemaAtual ? 'orb' : 'gold')}</b></div>
          <div><span>Total</span><b><Moeda gema={gemaAtual} />{fmtPreco(bruto, gemaAtual ? 'orb' : 'gold')}</b></div>
          <div><span>Taxa ({(pct * 100).toLocaleString('pt-BR')}%)</span><b><Moeda gema={gemaAtual} />{fmtPreco(taxa, gemaAtual ? 'orb' : 'gold')}</b></div>
          <div className="merc__meu-info--liq"><span>Você recebe</span><b><Moeda gema={gemaAtual} />{fmtPreco(bruto - taxa, gemaAtual ? 'orb' : 'gold')}</b></div>
          <div className="merc__meu-info--larga"><span>Situação</span><b>{[situacao, lib || ''].filter(Boolean).join(' · ') || '—'}</b></div>
        </section>

        {vista === 'ver' && (
          <div className="merc__meu-acoes">
            <button type="button" className="sniper__btn" disabled={ocupado} onClick={() => { setVista('editar'); setMsg(null); }}>Editar</button>
            <button type="button" className="sniper__btn sniper__btn--perigo" disabled={ocupado} onClick={() => { setConfirmando(true); setMsg(null); }}>Remover</button>
          </div>
        )}

        {/* edição: marque o que quer mudar */}
        {vista === 'editar' && (
          <section className="merc__menu-sec">
            <h4>O que você quer mudar?</h4>

            <div className={`merc__mudar ${mudar.preco ? 'is-on' : ''}`}>
              <label className="merc__mudar-topo">
                <input type="checkbox" checked={mudar.preco} onChange={() => marcar('preco')} /> Preço{qtdAtual > 1 ? ' por unidade' : ''}
              </label>
              {mudar.preco && (
                <input className="sniper__input" inputMode="numeric" autoFocus value={precoNovo} aria-label="Novo preço"
                  onChange={(e) => setPrecoNovo(e.target.value.replace(/\D/g, ''))} />
              )}
            </div>

            <div className={`merc__mudar ${mudar.moeda ? 'is-on' : ''}`}>
              <label className="merc__mudar-topo">
                <input type="checkbox" checked={mudar.moeda} onChange={() => marcar('moeda')} /> Moeda
              </label>
              {mudar.moeda && (
                <div className="merc__duo" role="group" aria-label="Nova moeda">
                  <button type="button" className={`merc__filtro ${moedaNova === 'gold' ? 'is-on' : ''}`} onClick={() => setMoedaNova('gold')}>Ouro</button>
                  <button type="button" className={`merc__filtro ${moedaNova === 'orb' ? 'is-on' : ''}`} onClick={() => setMoedaNova('orb')}>Gemas</button>
                </div>
              )}
            </div>

            {algumaMudanca && (
              <p className="merc__menu-nota merc__mudar-prev">
                Ficaria: {pt(novaQtd)} × <Moeda gema={novaGema} />{fmtPreco(novoPreco, novaGema ? 'orb' : 'gold')} = <Moeda gema={novaGema} />{fmtPreco(novoBruto, novaGema ? 'orb' : 'gold')}
                {' '}· taxa {fmtPreco(novaTaxa.taxa, novaGema ? 'orb' : 'gold')} ({(novaTaxa.pct * 100).toLocaleString('pt-BR')}%)
                {' '}· você recebe <b>{fmtPreco(novoBruto - novaTaxa.taxa, novaGema ? 'orb' : 'gold')}</b>
              </p>
            )}
            {algumaMudanca && !valido && <p className="merc__menu-aviso">Informe um preço maior que zero, diferente do atual (ou escolha outra moeda).</p>}

            <div className="merc__meu-acoes">
              <button type="button" className="sniper__btn" disabled={ocupado} onClick={() => { setVista('ver'); setMsg(null); }}>Voltar</button>
              <button type="button" className="sniper__btn sniper__btn--primario" disabled={ocupado || !valido} onClick={() => { setMsg(null); setConfirmandoEdicao(true); }}>Salvar</button>
            </div>
          </section>
        )}

        {msg && <p className={`merc__menu-msg merc__menu-msg--${msg.tipo === 'espera' ? 'aviso' : msg.tipo}`}>{msg.texto}</p>}
      </div>

      {confirmandoEdicao && (() => {
        const mAntes = gemaAtual ? 'orb' : 'gold';
        const mDepois = novaGema ? 'orb' : 'gold';
        return (
          <ConfirmarAnuncio
            titulo="Confirmar alteração?"
            resumo={<>Alterar o anúncio de <b>{nome}</b>{contaNome ? <> da <b>{contaNome}</b></> : null}.</>}
            linhas={[
              { rotulo: 'Quantidade', valor: pt(novaQtd) },
              { rotulo: qtdAtual > 1 ? 'Preço por unidade' : 'Preço', antes: <><Moeda gema={gemaAtual} />{fmtPreco(precoAtual, mAntes)}</>, valor: <><Moeda gema={novaGema} />{fmtPreco(novoPreco, mDepois)}</> },
              { rotulo: 'Total', antes: <><Moeda gema={gemaAtual} />{fmtPreco(bruto, mAntes)}</>, valor: <><Moeda gema={novaGema} />{fmtPreco(novoBruto, mDepois)}</> },
              { rotulo: `Taxa (${(novaTaxa.pct * 100).toLocaleString('pt-BR')}%)`, valor: <><Moeda gema={novaGema} />{fmtPreco(novaTaxa.taxa, mDepois)}</> },
              { rotulo: 'Você recebe', antes: <><Moeda gema={gemaAtual} />{fmtPreco(bruto - taxa, mAntes)}</>, valor: <><Moeda gema={novaGema} />{fmtPreco(novoBruto - novaTaxa.taxa, mDepois)}</>, destaque: true },
            ]}
            confirmar="Salvar alteração"
            onConfirmar={salvar}
            onCancelar={() => setConfirmandoEdicao(false)}
          />
        );
      })()}

      {confirmando && (
        <div className="merc__confirma" role="alertdialog" aria-modal="true" aria-label="Confirmar a remoção"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmando(false); }}>
          <div className="confirm__card">
            <h3 className="confirm__titulo">Remover o anúncio?</h3>
            <div className="confirm__texto">
              Tirar <b>{nome}</b> do mercado?
              <div className="merc__confirma-det">{qtdAtual > 1 ? `${pt(qtdAtual)} × ` : ''}{fmtPreco(precoAtual, gemaAtual ? 'orb' : 'gold')} {gemaAtual ? 'gemas' : 'ouro'}{contaNome ? ` · ${contaNome}` : ''}</div>
            </div>
            <div className="confirm__acoes">
              <button type="button" className="confirm__btn" autoFocus onClick={() => setConfirmando(false)}>Cancelar</button>
              <button type="button" className="confirm__btn confirm__btn--primary" onClick={remover}>Remover</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
