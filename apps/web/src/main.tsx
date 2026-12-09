import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Lobby } from './Lobby';
import { isBreakProfile } from '../../../packages/game/src/breakProfiles';
import './styles/tokens.css';
import './styles/app.css';

const root = createRoot(document.getElementById('root')!);
const requested = new URLSearchParams(window.location.search).get('sbp');
if (import.meta.env.DEV && requested && isBreakProfile(requested)) {
  const seed = new URLSearchParams(window.location.search).get('seed');
  root.render(
    <StrictMode>
      <Lobby
        laboratoryProfile={requested}
        replaySeed={seed && /^[a-f\d]{64}$/i.test(seed) ? seed.toLowerCase() : undefined}
      />
    </StrictMode>,
  );
} else if (import.meta.env.DEV && requested === 'V17-hunt') {
  void import('./game/experimentalBreak').then(({ createDiagnosticGame }) =>
    root.render(
      <StrictMode>
        <App createGame={createDiagnosticGame} />
        <aside
          style={{
            position: 'fixed',
            top: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            background: '#1b241f',
            color: '#f6d36a',
            font: '10px/12px sans-serif',
            padding: '0 6px',
            whiteSpace: 'nowrap',
          }}
        >
          V17-hunt — experimental, não aprovado.{' '}
          <a href="/" style={{ color: 'white' }}>
            Voltar ao convencional
          </a>
        </aside>
      </StrictMode>,
    ),
  );
} else
  root.render(
    <StrictMode>
      <Lobby />
    </StrictMode>,
  );
