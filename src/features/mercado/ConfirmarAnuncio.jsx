import React, { useEffect } from 'react';
import '../../shared/components/ConfirmDialog/ConfirmDialog.css';
import './ConfirmarAnuncio.css';

// Popup de confirmação antes de anunciar ou editar um anúncio: mostra os valores para conferir.
//   linhas: [{ rotulo, valor (node), destaque? }]   |   de/para: opcional, mostra "antes → depois" em cada linha com `antes`
export default function ConfirmarAnuncio({ titulo, resumo, linhas, confirmar = 'Confirmar', ocupado = false, onConfirmar, onCancelar }) {
  useEffect(() => {
    // captura o Esc antes dos painéis de baixo: fecha só esta confirmação
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (!ocupado) onCancelar(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancelar, ocupado]);

  return (
    <div className="merc__confirma" role="alertdialog" aria-modal="true" aria-label={titulo}
      onMouseDown={(e) => { if (e.target === e.currentTarget && !ocupado) onCancelar(); }}>
      <div className="confirm__card confirmar-anuncio">
        <h3 className="confirm__titulo">{titulo}</h3>
        {resumo && <div className="confirmar-anuncio__resumo">{resumo}</div>}
        <dl className="confirmar-anuncio__lista">
          {linhas.map((l) => (
            <div key={l.rotulo} className={`confirmar-anuncio__linha ${l.destaque ? 'is-destaque' : ''}`}>
              <dt>{l.rotulo}</dt>
              <dd>{l.antes != null && <><span className="confirmar-anuncio__antes">{l.antes}</span><span aria-hidden="true" className="confirmar-anuncio__seta">→</span></>}{l.valor}</dd>
            </div>
          ))}
        </dl>
        <div className="confirm__acoes">
          <button type="button" className="confirm__btn" autoFocus onClick={onCancelar} disabled={ocupado}>Cancelar</button>
          <button type="button" className="confirm__btn confirm__btn--primary" onClick={onConfirmar} disabled={ocupado}>{ocupado ? 'Enviando…' : confirmar}</button>
        </div>
      </div>
    </div>
  );
}
