/**
 * Parâmetros de cada nível de robô. A diferença entre os níveis vem de:
 *  - quanto o robô "pensa" (número de simulações Monte Carlo);
 *  - quanto ruído há na leitura da própria mão (erros de avaliação);
 *  - frequência de jogadas desastradas (carta aleatória);
 *  - memória das cartas que já saíram na mão;
 *  - blefe, agressividade e atenção ao placar.
 */
import type { BotLevelId } from '@truco/shared';

export interface BotProfile {
  /** Simulações para avaliar a força da mão (decisões de truco). */
  samples: number;
  /** Simulações por carta candidata (0 = escolhe a carta por heurística). */
  playSamples: number;
  /** Ruído máximo (±) somado à chance estimada de vencer a mão. */
  noise: number;
  /** Chance de jogar uma carta qualquer, sem pensar. */
  blunder: number;
  /** Chance de pedir truco blefando, com mão fraca. */
  bluff: number;
  /** Desloca os limiares: positivo = pede e aceita mais. */
  aggression: number;
  /** Chance mínima de vencer a mão para pedir truco. */
  callAt: number;
  /** Margem de prudência somada ao ponto de equilíbrio para aceitar um pedido. */
  acceptMargin: number;
  /** Chance mínima para aumentar (seis, nove, doze) em vez de só aceitar. */
  raiseAt: number;
  /** Lembra as cartas já jogadas na mão (as que todos viram). */
  memory: boolean;
  /** Considera o placar (não arrisca à toa, aceita quando não tem o que perder). */
  scoreAware: boolean;
  /** Lê os adversários: quem pediu ou aceitou truco provavelmente tem carta boa. */
  readOpponents: boolean;
  /** Considera jogar carta coberta. */
  covered: boolean;
  /** Conversa com o parceiro humano (sinais e falas de dupla). */
  talks: boolean;
}

export const BOT_PROFILES: Record<BotLevelId, BotProfile> = {
  // Erra muitas cartas, aceita pedido com mão ruim e quase nunca pede truco.
  bronze: { samples: 12, playSamples: 0, noise: 0.35, blunder: 0.5, bluff: 0.03, aggression: 0, callAt: 0.8, acceptMargin: -0.05, raiseAt: 0.9, memory: false, scoreAware: false, readOpponents: false, covered: false, talks: false },
  // Pede truco no escuro e corre fácil.
  ouro: { samples: 20, playSamples: 0, noise: 0.25, blunder: 0.25, bluff: 0.2, aggression: 0, callAt: 0.6, acceptMargin: 0.2, raiseAt: 0.85, memory: false, scoreAware: false, readOpponents: false, covered: false, talks: true },
  // Fundamentos sólidos: economiza cartas e lembra o que saiu.
  platina: { samples: 40, playSamples: 0, noise: 0.12, blunder: 0.08, bluff: 0.06, aggression: 0, callAt: 0.7, acceptMargin: 0.12, raiseAt: 0.8, memory: true, scoreAware: false, readOpponents: false, covered: false, talks: true },
  // Escolhe cada carta por simulação e respeita o placar.
  diamante: { samples: 70, playSamples: 16, noise: 0.08, blunder: 0.03, bluff: 0.07, aggression: 0, callAt: 0.7, acceptMargin: 0.15, raiseAt: 0.8, memory: true, scoreAware: true, readOpponents: false, covered: false, talks: true },
  // Lê os pedidos dos adversários e blefa depois da primeira vaza.
  mestre: { samples: 120, playSamples: 32, noise: 0.05, blunder: 0.01, bluff: 0.08, aggression: 0, callAt: 0.68, acceptMargin: 0.15, raiseAt: 0.8, memory: true, scoreAware: true, readOpponents: true, covered: true, talks: true },
  elite: { samples: 220, playSamples: 60, noise: 0.03, blunder: 0.004, bluff: 0.08, aggression: 0, callAt: 0.68, acceptMargin: 0.15, raiseAt: 0.8, memory: true, scoreAware: true, readOpponents: true, covered: true, talks: true },
  // Sem ruído nem descuido: milhares de simulações por decisão.
  desafiante: { samples: 400, playSamples: 110, noise: 0, blunder: 0, bluff: 0.08, aggression: 0, callAt: 0.68, acceptMargin: 0.15, raiseAt: 0.8, memory: true, scoreAware: true, readOpponents: true, covered: true, talks: true },
};
