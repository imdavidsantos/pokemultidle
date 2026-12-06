import React, { useEffect, useRef } from 'react';
import './EconomiaOverlay.css';

const TEXTOS = {
  on: { titulo: 'Modo economia ligado', detalhe: 'Telas escondidas, jogos a 5 fps e sem som. Sniper, restock e resgates continuam rodando.' },
  ultra: { titulo: 'Modo ultra economia ligado', detalhe: 'A janela fica oculta na bandeja do sistema (clique no ícone para voltar). Sniper, restock e resgates continuam rodando.' },
};

export default function EconomiaOverlay({ modo, onSair }) {
  const botao = useRef(null);
  useEffect(() => { botao.current?.focus(); }, []);
  const { titulo, detalhe } = TEXTOS[modo] ?? TEXTOS.on;

  return (
    <div className="economia" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="economia__caixa">
        <h2 className="economia__titulo">{titulo}</h2>
        <p className="economia__texto">{detalhe}</p>
        <button ref={botao} type="button" className="economia__sair" onClick={onSair}>
          Sair do modo economia
        </button>
        <span className="economia__dica">ou aperte Esc</span>
      </div>
    </div>
  );
}
