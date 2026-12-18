import {
  DEFAULT_TALECLUE_CONFIG,
  HUEHINT_RANKS,
  type HitlineConfig,
  type HuehintConfig,
  type TaleclueConfig,
  type WhoamiConfig,
} from "@resenhark/shared";
import { MODE_LABEL, modeOf } from "./whoami";

export function taleclueFullRules(config: TaleclueConfig = DEFAULT_TALECLUE_CONFIG): string[] {
  return [
    "Jogue com 3 a 8 jogadores. Cada pessoa recebe 6 cartas; com 3 jogadores, recebe 7 cartas e joga 2 iscas. O narrador muda a cada rodada.",
    `Pista: o narrador escolhe uma carta da mão e escreve uma pista de 1 a 30 caracteres. Prazo: ${config.clueSeconds} s.`,
    `Iscas: os demais escolhem 1 carta que combine com a pista; com 3 jogadores, escolhem 2. Prazo: ${config.decoySeconds} s.`,
    `Voto: as cartas são embaralhadas na mesa. Cada pessoa, exceto o narrador, vota na carta que acredita ser dele. Não vale votar nas próprias cartas. Prazo: ${config.voteSeconds} s.`,
    "Revelação: em 15 s, veja a carta do narrador, os votos, os pontos pelos acertos, os pontos das iscas e o avanço no tabuleiro.",
    "Cada voto em uma isca dá 1 ponto a quem a jogou, além dos pontos da tabela, sem limite. Com 2 iscas, os bônus das duas são somados. Só votos enviados contam.",
    `A partida termina após a revelação em que alguém alcança ${config.targetPoints} pontos. Vence quem tem mais pontos; empate na maior pontuação divide a vitória. Os pontos podem ultrapassar a meta; a posição no tabuleiro para na última casa.`,
    "O jogo também termina se o baralho não puder completar as mãos ou restarem menos de 3 jogadores; vence a maior pontuação. Se o dono encerrar a partida, não há vencedores.",
    "Se o narrador não enviar a pista no prazo, a rodada é anulada, sem pontos. Se alguém não jogar as iscas, o servidor escolhe cartas da sua mão automaticamente. Se alguém não votar, seu voto não entra na pontuação.",
    "Sem ninguém online, o tempo pausa. Quando alguém volta, a fase reinicia seu prazo completo. Quem entra durante a partida acompanha como espectador, sem mão.",
  ];
}

export const TALECLUE_SCORING_RULES = {
  caption: "Pontos por acertar",
  headers: ["Situação", "Narrador", "Quem acertou", "Quem errou"],
  rows: [
    ["Alguns acertaram", "3", "3", "0"],
    ["Todos acertaram", "0", "2", "—"],
    ["Ninguém acertou", "0", "—", "2"],
    ["Ninguém votou", "0", "—", "—"],
  ],
} as const;

/** Thresholds come from the same contract used by the game engine. */
export const HUEHINT_RANK_RULES = HUEHINT_RANKS.map(({ rank, min }, index) => ({
  rank,
  range:
    index === 0
      ? `${min * 100}% a 100%`
      : `${min * 100}% a menos de ${HUEHINT_RANKS[index - 1].min * 100}%`,
  result: index <= HUEHINT_RANKS.findIndex((entry) => entry.rank === "B") ? "Vitória" : "Derrota",
}));

export const GAME_RULES = {
  hitline: {
    name: "Hitline",
    players: "1 a 15 jogadores",
    summary: "Adivinhe o ano da música e monte sua linha do tempo.",
    shortRules: [
      "Toca um trecho de música e você encaixa a carta na sua linha do tempo, pelo ano de lançamento.",
      "Acertar título ou artista dá fichas, que servem para pular, comprar uma carta ou contestar.",
      "Vence quem completar a linha do tempo primeiro, com 5 a 15 cartas.",
    ],
    rules: [
      "Toca um trecho de música. Encaixe a música na sua linha do tempo pelo ano de lançamento.",
      "Acertou a posição, a carta é sua. Errou, ela vai para o descarte.",
      "Acertar título ou artista dá ficha. A ficha serve para pular a música, comprar uma carta ou contestar o palpite de outra pessoa.",
      "Vence quem completar a linha do tempo primeiro (de 5 a 15 cartas).",
    ],
  },
  huehint: {
    name: "Huehint",
    players: "Solo ou 2 a 15 jogadores",
    summary: "Uma dica, uma cor. Quem chega mais perto?",
    shortRules: [
      "Quem dá a dica vê uma cor e a descreve em até 4 palavras. Os outros recriam a cor.",
      "Cada palpite vale de 0 a 10, e quem deu a dica ganha a média da rodada.",
      "Jogue solo como um jogo de memória, em dupla de forma cooperativa com um amigo, ou numa competição em grupo.",
    ],
    rules: [
      'Na sua vez, só você vê uma cor. Dê um nome para ela em até 4 palavras, sem números. Ex.: "Vermelho McQueen".',
      "Os outros recriam a cor ajustando matiz, saturação e brilho.",
      "Cada palpite vale de 0 a 10, conforme o olho percebe a diferença. Quem deu a dica ganha a média da rodada.",
      "Todos dão dica (de 1 a 5 voltas), alternando a cada rodada. A tela mostra quem dá a dica agora e quem dá a próxima.",
      "Com exatamente 2 jogadores no início, vocês jogam em dupla: a nota e o rank são coletivos. B para vencer; A e S também são vitória.",
      "A nota da dupla soma as notas das rodadas, até 10 por rodada revelada. Durante a partida, o rank é provisório.",
      "Com 3 ou mais jogadores, vence a maior soma. Em empate, todos com a maior soma dividem a vitória.",
      "Se a partida for encerrada pelo dono ou por saída de jogador, a dupla fica sem rank, vitória ou derrota.",
      "Sozinho: a cor aparece por 5 s, e você recria de memória.",
    ],
  },
  taleclue: {
    name: "Taleclue",
    players: "3 a 8 jogadores",
    summary: "Uma pista, várias cartas. Encontre a carta do narrador.",
    shortRules: [
      "O narrador escolhe uma carta da mão e dá uma pista de até 30 caracteres.",
      "Os demais jogam uma isca (duas com três jogadores) e votam sem escolher cartas próprias.",
      "Alguns acertos dão três pontos ao narrador e a quem acertou; todos ou nenhum dão dois aos votantes. Votos em iscas dão um ponto ao dono.",
    ],
    rules: taleclueFullRules(),
  },
  whoami: {
    name: "$sudo whoami",
    players: "2 a 12 jogadores",
    summary: "Todo mundo sabe quem você é, menos você.",
    shortRules: [
      "Cada pessoa escreve uma pessoa, personagem ou conceito, e o jogo sorteia para outra.",
      "Você vê a palavra de todos, menos a sua. Pergunte em call ou no jogo e palpite à vontade.",
      "Vence quem tiver a menor soma de tempos depois de 1 a 3 rodadas.",
    ],
    rules: [
      "No começo de cada rodada, todos escrevem uma pessoa, personagem ou conceito de até 40 caracteres. O jogo sorteia cada palavra para outra pessoa.",
      "A rodada abre 3 s depois da última palavra. O dono pode começar sem quem falta; quem não escreveu fica sem palavra, e a rodada conta como tempo cheio.",
      "Rotação: todos descobrem ao mesmo tempo, em 3, 5 ou 7 minutos, e o grupo combina na call quem pergunta. Você vê a palavra dos outros e ??? na sua.",
      "Jogador da rodada: uma pessoa por vez pergunta e palpita, com 2, 3 ou 5 minutos por vez, e os outros respondem. O tempo conta só a partir da sua vez. Quem está na vez pode Desistir, e o dono pode Pular vez; os dois contam como tempo cheio.",
      "Pergunte de voz ou no próprio jogo. O time responde Sim, Não, Mais ou menos ou com uma dica que não pode conter a palavra.",
      "Palpite quantas vezes quiser. Errar custa uma pausa de 3 s, e o time vê seus palpites.",
      "Quem escreveu a palavra pode aceitar um palpite que o jogo recusou. Vale o tempo em que ele foi enviado.",
      "Vence a menor soma de tempos. Sem acertar, a rodada conta inteira. Empate divide a posição, e sem nenhum acerto não há vencedor.",
      "Em call, não compartilhe a tela do jogo: ela mostra as palavras dos outros.",
      "O tempo não pausa se alguém cair. Ao voltar, a pessoa continua de onde parou. Quem entra durante a partida assiste.",
    ],
  },
} as const;

export type GameType = keyof typeof GAME_RULES;
export type RulesSetup =
  | { type: "hitline"; config: HitlineConfig }
  | { type: "huehint"; config: HuehintConfig }
  | { type: "taleclue"; config: TaleclueConfig }
  | { type: "whoami"; config: WhoamiConfig };

/** The game's color on the home card and on the rules. */
export const GAME_COLOR: Record<GameType, string> = {
  hitline: "bg-game-hitline",
  huehint: "bg-game-huehint",
  taleclue: "bg-game-taleclue",
  whoami: "bg-game-whoami",
};

export function currentSettings(setup: RulesSetup): string[] {
  if (setup.type === "whoami") {
    const mode = modeOf(setup.config);
    return [
      `Modo: ${MODE_LABEL[mode]}`,
      `Tempo por ${mode === "spotlight" ? "vez" : "rodada"}: ${setup.config.minutes} min`,
      `Rodadas: ${setup.config.rounds}`,
    ];
  }
  if (setup.type === "taleclue")
    return [
      `Meta de pontos: ${setup.config.targetPoints}`,
      `Tempo da pista: ${setup.config.clueSeconds} s`,
      `Tempo das iscas: ${setup.config.decoySeconds} s`,
      `Tempo do voto: ${setup.config.voteSeconds} s`,
      `Máximo de jogadores: ${setup.config.maxPlayers}`,
    ];
  return setup.type === "hitline"
    ? [
        `Vence com ${setup.config.targetCards} cartas`,
        `Tempo de contestação: ${setup.config.contestSeconds} s`,
        `Tempo de palpite: ${setup.config.guessSeconds} s`,
        `Máximo de jogadores: ${setup.config.maxPlayers}`,
      ]
    : [
        `Voltas por jogador: ${setup.config.turnsPerPlayer}`,
        `Tempo da dica: ${setup.config.hintSeconds} s`,
        `Tempo de palpite: ${setup.config.guessSeconds} s`,
        `Máximo de jogadores: ${setup.config.maxPlayers}`,
      ];
}
