import { acharEspecie } from './evolucaoFinal.js';
import { buscar, buscarSufixo } from './mercadoUtils.js';

const somaBase = (e) => (e ? e.baseHp + e.baseAtk + e.baseDef + e.baseSpAtk + e.baseSpDef + e.baseSpeed : undefined);
const iv = (chave) => (c) => buscarSufixo(c, `ivs.${chave}`);

// [chave, rótulo, como ler do anúncio]
export const FAIXAS = [
  ['potencia', 'Potência', (c) => buscar(c, ['potencia'])],
  ['qualidade', 'Qualidade', (c) => buscar(c, ['quality'])],
  ['nota', 'Nota', (c) => buscar(c, ['nota'])],
  ['bst', 'BST', (c) => somaBase(acharEspecie(buscar(c, ['speciesId']), buscar(c, ['nome', 'pokemonNome'])))],
];
export const FAIXAS_IV = [
  ['ivHp', 'HP', iv('hp')], ['ivAtk', 'ATK', iv('atk')], ['ivDef', 'DEF', iv('def')],
  ['ivSpAtk', 'Sp.ATK', iv('spAtk')], ['ivSpDef', 'Sp.DEF', iv('spDef')], ['ivSpd', 'SPD', iv('speed')],
];

const limite = (txt) => {
  const t = String(txt ?? '').replace(',', '.');
  return t === '' || Number.isNaN(Number(t)) ? null : Number(t);
};

export const temFaixa = (faixas) => [...FAIXAS, ...FAIXAS_IV].some(([k]) => limite(faixas[k]?.min) !== null || limite(faixas[k]?.max) !== null);

// anúncio sem o dado fica de fora quando há limite para ele
export function passaFaixas(campos, faixas) {
  return [...FAIXAS, ...FAIXAS_IV].every(([k, , ler]) => {
    const min = limite(faixas[k]?.min);
    const max = limite(faixas[k]?.max);
    if (min === null && max === null) return true;
    const v = Number(ler(campos) ?? NaN);
    return !Number.isNaN(v) && (min === null || v >= min) && (max === null || v <= max);
  });
}
