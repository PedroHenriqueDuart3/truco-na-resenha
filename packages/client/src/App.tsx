import { useEffect } from 'react';
import { unlockAudio } from './audio/sound';
import { OfflineBanner, Toasts } from './components/common';
import { startConnection } from './net/connection';
import { GameScreen } from './screens/GameScreen';
import { HelpScreen } from './screens/HelpScreen';
import { HomeScreen } from './screens/HomeScreen';
import { LobbyScreen } from './screens/LobbyScreen';
import { QueueScreen } from './screens/QueueScreen';
import { ResultScreen } from './screens/ResultScreen';
import { useGame } from './store/useGame';

export function App() {
  const screen = useGame((s) => s.screen);
  const helpOpen = useGame((s) => s.helpOpen);

  useEffect(() => {
    startConnection();
    // Áudio só pode iniciar após um gesto do usuário (políticas dos navegadores móveis).
    const unlock = () => void unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  return (
    <>
      <div className="room-bg" aria-hidden="true" />
      <div className="screen" key={screen === 'result' ? 'game' : screen}>
        {screen === 'home' && <HomeScreen />}
        {screen === 'queue' && <QueueScreen />}
        {screen === 'lobby' && <LobbyScreen />}
        {(screen === 'game' || screen === 'result') && <GameScreen />}
      </div>
      {screen === 'result' && <ResultScreen />}
      {screen !== 'home' && <OfflineBanner />}
      {helpOpen && <HelpScreen />}
      <Toasts />
    </>
  );
}
