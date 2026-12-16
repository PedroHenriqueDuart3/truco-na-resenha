import { makeCard, RANKS, SIGNALS, type Rank, type Suit } from '@truco/shared';
import { PlayingCard } from '../components/cards/PlayingCard';
import { SuitShape } from '../components/cards/SuitIcon';
import { Icon, SignalIcon } from '../components/icons';
import { useGame } from '../store/useGame';

const COMMON_ORDER: Rank[] = [...RANKS].reverse(); // 3 → 4
const MANILHA_ORDER: Suit[] = ['paus', 'copas', 'espadas', 'ouros'];
const MANILHA_NAMES: Record<Suit, string> = { paus: 'Zap', copas: 'Copas', espadas: 'Espadilha', ouros: 'Pica-fumo' };

/** Naipe desenhado (o caractere vira emoji em alguns celulares). */
const SuitMark = ({ suit }: { suit: Suit }) => (
  <svg viewBox="0 0 100 100" className="ico" aria-hidden="true" fill={suit === 'copas' || suit === 'ouros' ? '#ff7a6e' : 'currentColor'}>
    <SuitShape suit={suit} />
  </svg>
);

export function HelpScreen() {
  const close = () => useGame.getState().set({ helpOpen: false });
  return (
    <div className="help" role="dialog" aria-modal="true" aria-label="Como jogar">
      <header className="help__head">
        <h1>Como jogar</h1>
        <button type="button" className="icon-btn" aria-label="Fechar" onClick={close}><Icon name="close" /></button>
      </header>
      <div className="help__body">
        <section>
          <h2>O jogo</h2>
          <p>
            Truco Paulista em <strong>duplas</strong> (2 contra 2), <strong>trios</strong> (3 contra 3) ou <strong>mano a mano</strong> (1 contra 1), com baralho de 40 cartas (sem 8, 9, 10 e coringas).
            Cada jogador recebe 3 cartas. Ganha quem fizer <strong>12 pontos</strong> primeiro.
          </p>
          <p>
            Cada <strong>mão</strong> tem até 3 <strong>vazas</strong> (rodadas de uma carta por jogador). O time que vencer 2 vazas leva a mão.
            Parceiros e adversários sentam intercalados e o jogo gira no sentido anti-horário.
          </p>
        </section>

        <section>
          <h2>Força das cartas</h2>
          <p>Da mais forte para a mais fraca (cartas comuns):</p>
          <div className="help__cards">
            {COMMON_ORDER.map((r) => (
              <PlayingCard key={r} card={makeCard(r, 'espadas')} size="xs" />
            ))}
          </div>
          <p className="help__small">Cartas comuns do mesmo valor empatam, não importa o naipe.</p>
        </section>

        <section>
          <h2>Manilhas e vira</h2>
          <p>
            Depois de distribuir, uma carta é virada na mesa: a <strong>vira</strong>. As <strong>manilhas</strong> são as cartas do valor
            seguinte ao da vira — e vencem todas as outras. Depois do 3, volta para o 4.
          </p>
          <div className="help__example">
            <div>
              <small>Vira</small>
              <PlayingCard card={makeCard('5', 'copas')} size="sm" />
            </div>
            <span className="help__arrow"><Icon name="arrow" /></span>
            <div>
              <small>Manilhas (da maior para a menor)</small>
              <div className="help__cards">
                {MANILHA_ORDER.map((s) => (
                  <figure key={s}>
                    <PlayingCard card={makeCard('6', s)} size="xs" />
                    <figcaption>{MANILHA_NAMES[s]}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </div>
          <p className="help__small">Ordem dos naipes nas manilhas: <SuitMark suit="paus" /> paus (zap) &gt; <SuitMark suit="copas" /> copas &gt; <SuitMark suit="espadas" /> espadas &gt; <SuitMark suit="ouros" /> ouros.</p>
        </section>

        <section>
          <h2>Empates ("empatou")</h2>
          <ul>
            <li>Se as maiores cartas da vaza forem de times diferentes, a vaza empata.</li>
            <li>Empatou a 1ª: quem ganhar a 2ª leva a mão. Se a 2ª também empatar, decide a 3ª.</li>
            <li>Ganhou a 1ª e empatou a 2ª: leva quem ganhou a 1ª.</li>
            <li>Uma vaza para cada e empate na 3ª: leva quem ganhou a 1ª.</li>
            <li>Três empates: ninguém pontua.</li>
            <li>Após um empate, quem começou a vaza empatada começa a próxima.</li>
          </ul>
        </section>

        <section>
          <h2>Truco e pontuação</h2>
          <table className="help__table">
            <tbody>
              <tr><td>Mão normal</td><td>1 ponto</td></tr>
              <tr><td>TRUCO</td><td>3 pontos</td></tr>
              <tr><td>SEIS</td><td>6 pontos</td></tr>
              <tr><td>NOVE</td><td>9 pontos</td></tr>
              <tr><td>DOZE</td><td>12 pontos</td></tr>
            </tbody>
          </table>
          <ul>
            <li>Na sua vez, toque em <strong>TRUCO!</strong> antes de jogar a carta.</li>
            <li>O time adversário pode <strong>aceitar</strong>, <strong>correr</strong> (vocês ganham o valor anterior) ou <strong>aumentar</strong> (seis, nove, doze).</li>
            <li>Depois de aceitar, só o time que aceitou pode pedir o próximo aumento.</li>
            <li>A partir da 2ª vaza você pode jogar uma carta <strong>coberta</strong> (virada): ela não vence ninguém, mas esconde sua carta.</li>
          </ul>
        </section>

        <section>
          <h2>Mão de onze e mão de ferro</h2>
          <ul>
            <li><strong>Mão de onze:</strong> o time com 11 pontos vê as cartas dos parceiros e decide se joga. Se jogar, a mão vale 3; se correr, os adversários ganham 1. Não há truco nessa mão.</li>
            <li><strong>Mão de ferro:</strong> se os dois times tiverem 11, todos jogam às cegas (ninguém vê as próprias cartas). Quem ganhar a mão vence a partida.</li>
          </ul>
        </section>

        <section>
          <h2>Sinais</h2>
          <p>
            Toque em <strong>Sinais</strong> para mandar um gesto <strong>só para o seu time</strong> — os adversários não veem nada.
            Os sinais são opcionais e não revelam suas cartas: é você quem decide o que quer dizer.
          </p>
          <ul className="help__signals">
            {SIGNALS.map((s) => (
              <li key={s.id}>
                <SignalIcon id={s.id} />
                <strong>{s.gesture}</strong> — {s.meaning}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2>Times e mesa</h2>
          <ul>
            <li>Os times são sempre <strong>sorteados</strong> pelo servidor quando a partida começa, na fila online e na mesa privada. Ninguém escolhe e não dá para trocar.</li>
            <li>Você fica sempre embaixo. No 2x2, o parceiro fica em cima; no 3x3, os dois parceiros ficam nos cantos de cima. Times: <span className="help__blue">Azul</span> e <span className="help__red">Vermelho</span>.</li>
            <li>Use <strong>Falas</strong> para mensagens rápidas para a mesa ou só para o seu time.</li>
            <li>No <strong>1x1</strong> não há parceiro: o adversário senta à sua frente, não existem sinais nem falas de dupla, e na mão de onze você decide só com as suas cartas.</li>
          </ul>
        </section>

        <section>
          <h2>Robôs</h2>
          <ul>
            <li>Em <strong>Contra robôs</strong> você joga na hora, sem esperar ninguém: no 2x2 com um robô de parceiro contra dois; no 3x3 com dois parceiros contra três; no 1x1, contra um robô.</li>
            <li>Sete níveis: Bronze, Ouro, Platina, Diamante, Mestre, Elite e Desafiante. Os mais fortes lembram as cartas que saíram, leem os seus pedidos de truco e blefam.</li>
            <li>Robôs só enxergam as próprias cartas, como qualquer jogador. E aparecem sempre com o selo <Icon name="bot" /> na mesa: nunca se passam por pessoas, e não entram na fila de partidas online.</li>
            <li>O robô parceiro manda sinais e dá opinião para o time, mas deixa com você a decisão de aceitar ou correr.</li>
          </ul>
        </section>

        <section>
          <h2>Tempo, quedas e abandono</h2>
          <ul>
            <li>Cada jogada tem 30 segundos. Se o tempo acabar, o jogo joga a sua carta mais fraca (ou corre do pedido).</li>
            <li>Caiu a conexão ou atualizou a página? Volte em até 90 segundos para retomar do mesmo ponto.</li>
            <li>Quem sai da partida (ou não volta a tempo) entrega a vitória para o time adversário (W.O.).</li>
          </ul>
        </section>

        <section className="help__fair">
          <p>Truco na Resenha é grátis e só para diversão: sem apostas, sem dinheiro, sem compras.</p>
        </section>
      </div>
    </div>
  );
}
