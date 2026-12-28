import { useEffect } from 'react';

const ESPERA_INICIAL_MS = 8000;
const INTERVALO_MS = 2500;

export function createStreamAutoStart(loja) {
  let jaIniciou = false;

  return function useStreamAutoStart(accounts) {
    const chave = accounts.map((a) => a.slot).join(',');

    useEffect(() => {
      if (!loja.disponivel()) return;
      loja.iniciarPonte(); // lê logo o que o processo principal já está rodando
      loja.iniciarVerificacaoParceiros();
    }, []);

    useEffect(() => {
      if (!chave || !loja.disponivel()) return undefined;
      const slots = chave.split(',');
      const t = setTimeout(() => {
        if (jaIniciou || !loja.autoIniciarAtivo()) return;
        jaIniciou = true;
        loja.iniciarAutomatico(slots, INTERVALO_MS);
      }, ESPERA_INICIAL_MS);
      return () => clearTimeout(t);
    }, [chave]);
  };
}
