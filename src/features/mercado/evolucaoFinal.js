import pokedexJson from '../vale/pokedex.json';
import { criarPokedex } from '../vale/criarPokedex.js';
import especiesNota from './especiesNota.json';
import passivasPvp from './passivasPvp.json';
import { notaCalculadora } from './notaCalculadora.js';
import { BONUS_POT, RARIDADES_LENDARIAS, norm } from '../vale/pokeInfo.js';

const pokedex = criarPokedex(pokedexJson);

export const STATS_EVO = [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spAtk', 'SpA'], ['spDef', 'SpD'], ['speed', 'SPD']];

export function acharEspecie(speciesId, nome) {
  const porId = Number(speciesId) > 0 ? pokedex.porId.get(Number(speciesId)) : null;
  if (porId) return porId;
  const limpo = String(nome || '').replace(/^\s*(shiny|★)\s*/i, '');
  return pokedex.porNome.get(norm(limpo)) ?? null;
}

const ehMega = (nome) => /^(Mega|Primal) /.test(nome);
const idPorNome = new Map(Object.entries(especiesNota).map(([id, e]) => [norm(e.n), Number(id)]));

// especiesNota.json vem dos dados do jogo (os mesmos da calculadora): n = nome, b = stats base,
// f = formas que ainda alcança (evoluções e Megas), a = formas anteriores (para a nota).
function especieDoJogo(speciesId, nome) {
  const id = especiesNota[speciesId] ? Number(speciesId) : idPorNome.get(norm(String(nome || '').replace(/^\s*(shiny|★)\s*/i, '')));
  return id ? { id, ...especiesNota[id] } : null;
}

// PvP da forma: r = alcance (1 é corpo a corpo, 2 a 4 atira de longe), p = passiva da espécie.
const pvpDe = (e) => ({ alcance: e.r, passiva: passivasPvp[e.p] ?? null });

// Caminho de evolução da espécie atual até cada forma que ela alcança.
function caminhos(origem) {
  const alcance = [origem.id, ...(origem.f || [])];
  const passos = new Map([[origem.id, [origem.n]]]);
  const fila = [origem.id];
  while (fila.length) {
    const id = fila.shift();
    const daqui = especiesNota[id].f || [];
    // filho direto = alcançável que não é alcançado por outra forma intermediária
    const diretos = daqui.filter((x) => alcance.includes(x) && !daqui.some((m) => m !== x && !ehMega(especiesNota[m].n) && especiesNota[m].f?.includes(x)));
    for (const x of diretos) {
      if (passos.has(x)) continue;
      passos.set(x, [...passos.get(id), especiesNota[x].n]);
      fila.push(x);
    }
  }
  return passos;
}

// "Peso de cada stat" da calculadora do jogo, na forma final: (base + 2×IV) × qualidade^expoente × potência × shiny (×4 lendário).
// É o stat base final já com os IVs/qualidade/potência/shiny, sem o nível, então dá para comparar Pokémon de níveis diferentes.
// f = { speciesId?, nome, quality, pot, shiny, ivs: [[rotulo, valor]] }. Devolve null se faltar dado. Refino não vem no anúncio (conta 0).
export function evolucaoFinal(f, nivelTreinador) {
  if (!f) return null;
  const esp = especieDoJogo(f.speciesId, f.nome);
  const q = Number(f.quality);
  const pot = Number(f.pot);
  if (!esp || !(q > 0) || !(pot >= 1 && pot <= 5)) return null;
  const ivPor = Object.fromEntries((f.ivs || []).map(([rot, v]) => [rot, Number(v)]));
  if (STATS_EVO.some(([, rot]) => !Number.isFinite(ivPor[rot]))) return null;

  const lendario = (id) => RARIDADES_LENDARIAS.has(pokedex.porId.get(id)?.rarity);
  const multDe = (id) => (1 + BONUS_POT[pot - 1]) * (f.shiny ? 3 : 1) * (lendario(id) ? 4 : 1);
  const calc = (base, mult, escala = 1) => STATS_EVO.map(([chave, rot], i) => {
    const expoente = chave === 'hp' || chave === 'speed' ? 0.95 : 0.8;
    return { chave, rot, valor: Math.round((base[i] + 2 * ivPor[rot]) * q ** expoente * mult * escala) };
  });

  const passos = caminhos(esp);
  const alcance = (esp.f || []).map((id) => ({ id, ...especiesNota[id] }));
  // Nota prevista na forma de destino. Se a nota do anúncio difere um pouco da conta (refino não vem no anúncio),
  // a diferença é levada junto. O mínimo de +0,1 por evolução já está na fórmula (formas anteriores).
  const ivs = STATS_EVO.map(([, rot]) => ivPor[rot]);
  const notaDe = (e) => notaCalculadora(e.b, ivs, q, pot, f.shiny, e.a);
  const notaJogo = Number(f.nota) > 0 ? Number(f.nota) : null;
  const diferenca = notaJogo === null ? 0 : notaJogo - notaDe(esp);
  const ajuste = Math.abs(diferenca) <= 0.15 ? diferenca : 0;
  const notaEm = (e) => {
    if (e.id === esp.id && notaJogo !== null) return notaJogo;
    return Math.max(0, Math.min(10, notaDe(e) + ajuste));
  };

  // Formas finais: não evoluem mais (fora Mega). Em evolução ramificada (Eevee), a de maior nota vem primeiro.
  const normais = alcance.filter((e) => !ehMega(e.n));
  const finais = (normais.length ? normais.filter((e) => !(e.f || []).some((id) => !ehMega(especiesNota[id].n))) : [esp])
    .map((e) => ({ ...e, nota: notaEm(e) }))
    .sort((a, b) => b.nota - a.nota);
  const final = finais[0] ?? { ...esp, nota: notaEm(esp) };
  const listaMegas = (ehMega(esp.n) ? [] : alcance.filter((e) => ehMega(e.n))).map((e) => ({ ...e, nome: e.n }));
  const megas = listaMegas.map((m) => ({ nome: m.nome, stats: calc(m.b, multDe(m.id)), nota: notaEm(m), pvp: pvpDe(m) }));
  const nivel = Number(f.nivel);
  const escala = nivel / 100;
  let atuais = null;
  const jaFinal = final.id === esp.id;
  const treinador = Number(nivelTreinador) > 0 ? Number(nivelTreinador) : null;
  if (nivel > 0) {
    // cada forma calculada no nível do Pokémon e, se já lido, no nível do treinador
    const noNivel = (id, base) => ({
      poke: calc(base, multDe(id), escala),
      trein: treinador ? calc(base, multDe(id), treinador / 100) : null,
    });
    const formas = [
      { nome: esp.n, curto: 'Atual', ...noNivel(esp.id, esp.b) },
      ...(jaFinal ? [] : [{ nome: final.n, curto: final.n, ...noNivel(final.id, final.b) }]),
      ...listaMegas.map((m) => ({ nome: m.nome, curto: m.nome.replace(final.n, '').replace(/\s+/g, ' ').trim() || m.nome, mega: true, ...noNivel(m.id, m.b) })),
    ];
    atuais = formas[0].poke.map((st, i) => ({
      ...st,
      formas: formas.map((x) => ({ nome: x.nome, curto: x.curto, mega: x.mega, valor: x.poke[i].valor, valorTreinador: x.trein?.[i].valor ?? null })),
    }));
  }
  return {
    atuais,
    nivel: nivel > 0 ? nivel : null,
    treinador,
    nomeFinal: final.n,
    jaFinal,
    caminho: passos.get(final.id) ?? [esp.n, final.n],
    stats: calc(final.b, multDe(final.id)),
    notaFinal: final.nota,
    atual: jaFinal ? null : { nome: esp.n, stats: calc(esp.b, multDe(esp.id)), nota: notaEm(esp), pvp: pvpDe(esp) },
    pvp: pvpDe(especiesNota[final.id]),
    outrasFinais: finais.slice(1).map((e) => ({ nome: e.n, nota: e.nota })),
    megas,
  };
}
