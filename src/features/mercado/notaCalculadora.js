// Nota N= (0 a 10): a mesma fórmula do jogo (nota-pokemon.mjs, usada pela calculadora PokePocket).
//   soma = os seis stats de nascimento: (base + 2×IV) × qualidade^expoente × potência × shiny
//   nota = onde esse Pokémon fica entre o pior e o melhor possível da espécie, em escala logarítmica
//   e nunca menor que a nota de uma forma anterior + 0,1 por evolução (a Mega conta como uma).
import { BONUS_POT } from '../vale/pokeInfo.js';

const EXPOENTES = [0.95, 0.8, 0.8, 0.8, 0.8, 0.95]; // HP, ATK, DEF, SpA, SpD, SPD
const REF = [80, 80, 80, 80, 80, 80];
const Q_MIN = 0.8;
const Q_MAX = 1.8;
const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

function soma(base, ivs, q, pot, shiny) {
  const mult = (1 + BONUS_POT[pot - 1]) * (shiny ? 3 : 1);
  return base.reduce((s, b, i) => s + Math.round((b + 2 * ivs[i]) * q ** EXPOENTES[i] * mult), 0);
}

const PIOR_REF = Math.log(soma(REF, [1, 1, 1, 1, 1, 1], Q_MIN, 1, false));
const MELHOR_SOMA = soma(REF, [32, 32, 32, 32, 32, 32], Q_MAX, 5, true);
const MELHOR_REF = Math.log(MELHOR_SOMA);

function score(base, ivs, q, pot, shiny) {
  const s = limitar(soma(base, ivs, q, pot, shiny), Math.exp(PIOR_REF), MELHOR_SOMA);
  return Math.round(limitar((10 * (Math.log(s) - PIOR_REF)) / (MELHOR_REF - PIOR_REF), 0, 10) * 1000) / 10000;
}

function naEspecie(base, ivs, q, pot, shiny) {
  const pior = score(base, [1, 1, 1, 1, 1, 1], Q_MIN, 1, false);
  const melhor = score(base, [32, 32, 32, 32, 32, 32], Q_MAX, 5, true);
  if (melhor <= pior) return 0;
  return Math.round(((10 * (limitar(score(base, ivs, q, pot, shiny), pior, melhor) - pior)) / (melhor - pior)) * 1000) / 1000;
}

// base e ivs na ordem HP, ATK, DEF, SpA, SpD, SPD. ancestrais = [[base, passos], ...]
export function notaCalculadora(base, ivs, q, pot, shiny, ancestrais = []) {
  const qual = limitar(q, Q_MIN, Q_MAX);
  let nota = naEspecie(base, ivs, qual, pot, shiny);
  for (const [anterior, passos] of ancestrais) {
    nota = Math.max(nota, Math.min(10, naEspecie(anterior, ivs, qual, pot, shiny) + 0.1 * passos));
  }
  return Math.round(nota * 1000) / 1000;
}
