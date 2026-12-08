import pokedexJson from '../vale/pokedex.json';
import { criarPokedex } from '../vale/criarPokedex.js';
import { MEGAS } from './megaBases.js';
import { BONUS_POT, RARIDADES_LENDARIAS, norm } from '../vale/pokeInfo.js';

const pokedex = criarPokedex(pokedexJson);

// chave do stat na ficha do jogo -> rótulo mostrado (mesma ordem do popup)
export const STATS_EVO = [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spAtk', 'SpA'], ['spDef', 'SpD'], ['speed', 'SPD']];

function acharEspecie(speciesId, nome) {
  const porId = Number(speciesId) > 0 ? pokedex.porId.get(Number(speciesId)) : null;
  if (porId) return porId;
  const limpo = String(nome || '').replace(/^\s*(shiny|★)\s*/i, '');
  return pokedex.porNome.get(norm(limpo)) ?? null;
}

// Segue a cadeia de evolução (evolvesToId) até a última forma. Devolve [{ esp, nivelEvolucao }] começando na espécie atual.
function cadeia(esp) {
  const passos = [{ esp, nivelEvolucao: null }];
  const vistos = new Set([esp.pokeId]);
  let atual = esp;
  while (atual.evolvesToId > 0) {
    const prox = pokedex.porId.get(atual.evolvesToId);
    if (!prox || vistos.has(prox.pokeId)) break;
    passos.push({ esp: prox, nivelEvolucao: atual.evolveLevel ?? null });
    vistos.add(prox.pokeId);
    atual = prox;
  }
  return passos;
}

const FORMAS_MEGA = (pokedexJson.creatures ?? pokedexJson).filter((c) => /^(Mega|Primal) /.test(c.name));

const BASE = { hp: 'baseHp', atk: 'baseAtk', def: 'baseDef', spAtk: 'baseSpAtk', spDef: 'baseSpDef', speed: 'baseSpeed' };

// "Peso de cada stat" da calculadora do jogo, na forma final: (base + 2×IV) × qualidade^expoente × potência × shiny (×4 lendário).
// É o stat base final já com os IVs/qualidade/potência/shiny, sem o nível, então dá para comparar Pokémon de níveis diferentes.
// f = { speciesId?, nome, quality, pot, shiny, ivs: [[rotulo, valor]] }. Devolve null se faltar dado. Refino não vem no anúncio (conta 0).
export function evolucaoFinal(f) {
  if (!f) return null;
  const esp = acharEspecie(f.speciesId, f.nome);
  const q = Number(f.quality);
  const pot = Number(f.pot);
  if (!esp || !(q > 0) || !(pot >= 1 && pot <= 5)) return null;
  const ivPor = Object.fromEntries((f.ivs || []).map(([rot, v]) => [rot, Number(v)]));
  if (STATS_EVO.some(([, rot]) => !Number.isFinite(ivPor[rot]))) return null;

  const passos = cadeia(esp);
  const final = passos[passos.length - 1].esp;
  const mult = (1 + BONUS_POT[pot - 1]) * (f.shiny ? 3 : 1) * (RARIDADES_LENDARIAS.has(final.rarity) ? 4 : 1);
  const calc = (base) => STATS_EVO.map(([chave, rot], i) => {
    const expoente = chave === 'hp' || chave === 'speed' ? 0.95 : 0.8;
    return { chave, rot, valor: Math.round((base[i] + 2 * ivPor[rot]) * q ** expoente * mult) };
  });
  const basesDe = (e) => STATS_EVO.map(([chave]) => e[BASE[chave]]);

  // megas (e primais) da forma final: vêm do pokedex.json ("Mega Tyranitar", "Mega Charizard X"…); se a pokédex não tiver, usa a tabela
  const doDex = FORMAS_MEGA.filter((e) => e.name === `Mega ${final.name}` || e.name === `Primal ${final.name}` || e.name.startsWith(`Mega ${final.name} `));
  const megas = doDex.length
    ? doDex.map((e) => ({ nome: e.name, stats: calc(basesDe(e)) }))
    : (MEGAS[final.name] || []).map(([nome, base]) => ({ nome, stats: calc(base) }));
  return { nomeFinal: final.name, jaFinal: passos.length === 1, caminho: passos.map((p) => p.esp.name), stats: calc(basesDe(final)), megas };
}
