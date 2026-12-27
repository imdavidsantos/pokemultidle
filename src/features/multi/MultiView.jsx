import React from 'react';
import { MULTI_URL } from '../../config';
import './MultiView.css';

// Modo Multi: a página oficial do jogo, com sessão própria (o login fica salvo).
export default function MultiView() {
  return (
    <main className="multi">
      <webview allowpopups="true" className="multi__webview" src={MULTI_URL} partition="persist:pokemultidle-multi" />
    </main>
  );
}
