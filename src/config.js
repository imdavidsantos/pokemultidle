export const APP_NAME = 'Pokemultidle';
export const GAME_URL = 'https://pokeidle.io/app';
export const MAX_ACCOUNTS = 4;
export const GAME_ORIGIN = new URL(GAME_URL).origin;   // https://pokeidle.io

// Resolução "de PC" simulada dentro de cada tela.
// O jogo enxerga uma janela deste tamanho e ela é reduzida visualmente para caber no painel.
export const VIRTUAL_WIDTH = 1920;
// Altura inicial; depois a altura é calculada para acompanhar a proporção do painel.
export const VIRTUAL_HEIGHT = 1080;

// Largura necessaria para o botão do helper interagir diferente
export const WIDE_QUERY = '(min-width: 1200px)';

// Modo boost: o jogo enxerga uma janela vertical deste tamanho
export const PHONE_WIDTH = 500;
export const PHONE_HEIGHT = 900;

export const BOOST_FPS = 5;

// Modo economia ("ligado" e "ultra"): fps do jogo nas telas escondidas
export const ECONOMIA_FPS = 5;

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

export const HUNT_SIM_URL = 'https://pokeidleguide.io/#hunt';

export const STORAGE_KEY = 'pokemultidle-v3-state';
