import { CHAVE_PRECOS } from './config';
import { lerJson, gravarJson, removerChave } from '../../../shared/storage';

let precosMem = null;

const lerCachePrecos = () => {
  if (precosMem) return precosMem;
  const salvo = lerJson(CHAVE_PRECOS);
  if (salvo?.precos) precosMem = { precos: salvo.precos, tentados: salvo.tentados ?? [] };
  return precosMem;
};

const guardarPrecos = (cache) => {
  precosMem = cache;
  gravarJson(CHAVE_PRECOS, cache);
};

const limparPrecos = () => {
  precosMem = null;
  removerChave(CHAVE_PRECOS);
};

export { lerCachePrecos, guardarPrecos, limparPrecos };
