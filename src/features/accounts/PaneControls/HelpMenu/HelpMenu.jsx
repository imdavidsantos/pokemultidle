import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { PokeHelpIcon } from '../../../../shared/icons/PokeHelpIcon';
import useDismiss from '../../../../shared/hooks/useDismiss';
import './HelpMenu.css';

// Largura mínima da barra da tela (em px) para mostrar todos os atalhos como ícones.
// Abaixo disso eles não cabem e voltam a ficar no menu do botão de ajuda.
// Aumente se os ícones começarem a ser cortados; diminua para o menu aparecer só em telas bem estreitas.
const INLINE_MIN_PX = 600;

// Largura da barra de controles desta tela (cada tela tem a sua: depende do layout e de quantas telas há)
function useLarguraDaBarra(ref) {
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const barra = ref.current?.closest('.controls');
    if (!barra) return undefined;
    const atualizar = () => setLargura(barra.getBoundingClientRect().width);
    atualizar();
    const ro = new ResizeObserver(atualizar);
    ro.observe(barra);
    return () => ro.disconnect();
  }, [ref]);
  return largura;
}

/**
 * actions: [{ id, label, icon, onClick, fechaMenu? }]
 * Barra larga: todos os atalhos aparecem como ícones, sem menu.
 * Barra estreita: só o botão de ajuda; o menu completo abre embaixo dele.
 */
export default function HelpMenu({ actions }) {
  const ref = useRef(null);
  const inline = useLarguraDaBarra(ref) >= INLINE_MIN_PX;
  const [open, setOpen] = useState(false);

  const fechar = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, fechar);

  const executar = (a) => {
    a.onClick();
    if (a.fechaMenu) fechar();   // ações que abrem outro painel fecham o menu para não sobrepor
  };

  return (
    <div className="help" ref={ref}>
      {inline ? (
        <div className="help__inline">
          {actions.map((a) => (
            <button key={a.id} className="help__action" onClick={() => a.onClick()} title={a.label} aria-label={a.label}>
              <span className="help__icon" aria-hidden="true">{a.icon}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <button
            className={`controls__btn ${open ? 'is-on' : ''}`}
            onClick={() => (open ? fechar() : setOpen(true))}
            aria-expanded={open}
            aria-label="Ajuda"
            title="Ajuda e atalhos"
          >
            <PokeHelpIcon />
          </button>

          {open && (
            <div className="help__popover" role="menu">
              {actions.map((a) => (
                <button key={a.id} className="help__action" role="menuitem" onClick={() => executar(a)}>
                  <span className="help__icon" aria-hidden="true">{a.icon}</span>
                  <span>{a.label}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
