import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Lobby } from './Lobby';
import './styles/tokens.css';
import './styles/app.css';

const root = createRoot(document.getElementById('root')!);
const requested = new URLSearchParams(window.location.search).get('sbp');
if (import.meta.env.DEV && /^CAB-(PGS|HC|LN)-B[02]$/.test(requested ?? '')) {
  void import('./game/cabBreak').then(({ createCabGame }) => {
    const seed = new URLSearchParams(window.location.search).get('seed');
    root.render(
      <StrictMode>
        <App
          createGame={(sound) => {
            const game = createCabGame(
              requested!,
              sound,
              Math.random,
              seed && /^[\da-f]{64}$/i.test(seed) ? () => seed : undefined,
            );
            (window as unknown as { __cab: typeof game }).__cab = game;
            return game;
          }}
        />
        <aside
          data-cab-lab
          style={{
            position: 'fixed',
            top: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            background: '#1b241f',
            color: '#f6d36a',
            font: '10px/13px sans-serif',
            padding: '0 6px',
            maxWidth: '100%',
            textAlign: 'center',
          }}
        >
          {requested} — experimental, não aprovado.{' '}
          <a href="/" style={{ color: 'white' }}>
            Padrão original
          </a>
          {' · '}
          <a href="/?sbp=CAB-PGS-B2" style={{ color: 'white' }}>
            PGS
          </a>
          {' · '}
          <a href="/?sbp=CAB-HC-B2" style={{ color: 'white' }}>
            HC
          </a>
          {' · '}
          <a href="/?sbp=CAB-LN-B2" style={{ color: 'white' }}>
            LN
          </a>
        </aside>
      </StrictMode>,
    );
  });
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
