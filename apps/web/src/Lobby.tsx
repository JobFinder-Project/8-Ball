import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { App } from './App';
import { GameController } from './game/GameController';
import { TABLES, type TableId } from '../../../packages/game/src/tables';
import { OnlineClient } from './network/OnlineClient';
import { AudioCredits } from './ui/AudioCredits';
import type { SoundEngine } from './audio/SoundEngine';
import './styles/lobby.css';

function serverUrl() {
  return (
    import.meta.env.VITE_MULTIPLAYER_URL ??
    (location.protocol === 'file:'
      ? 'ws://localhost:8080/multiplayer'
      : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/multiplayer`)
  );
}
function mutedPreference() {
  try {
    return localStorage.getItem('sinuca.muted') === 'true';
  } catch {
    return false;
  }
}
export function Lobby() {
  const [screen, setScreen] = useState<'menu' | 'offline' | 'online'>('menu'),
    [tableId, setTableId] = useState<TableId>('7ft');
  const [offlineTable, setOfflineTable] = useState<TableId>('7ft'),
    [muted, setMuted] = useState(mutedPreference),
    [confirm, setConfirm] = useState(false),
    [exitLostSession, setExitLostSession] = useState(false),
    [notice, setNotice] = useState<string | null>(null);
  const [, setSecond] = useState(0);
  const client = useMemo(() => new OnlineClient(serverUrl()), []),
    online = useSyncExternalStore(client.subscribe, client.getView),
    room = online.room;
  useEffect(() => {
    if (client.hasActiveSession()) {
      setScreen('online');
      client.resume();
    }
    const sync = () => {
      if (document.visibilityState === 'visible') client.sync();
    };
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      client.stop();
    };
  }, [client]);
  useEffect(() => {
    if (screen !== 'online') return;
    const t = setInterval(() => setSecond((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [screen]);
  const createOffline = useCallback(
    (sound: SoundEngine) =>
      new GameController(sound, undefined, undefined, false, undefined, TABLES[offlineTable].spec),
    [offlineTable],
  );
  const remote = client.game;
  const createOnline = useCallback(
    (sound: SoundEngine) => {
      remote!.attachAudio(sound);
      return remote!;
    },
    [remote],
  );
  const returnOnline = async () => {
    try {
      await client.leave();
      client.stop();
      setScreen('menu');
      setConfirm(false);
      setNotice(null);
    } catch (error) {
      setNotice(String(error));
    }
  };
  const cancel = async () => {
    if (online.connection !== 'online' && !online.queue && !room) {
      client.cancelLocalSearch();
      setScreen('menu');
      return;
    }
    try {
      await client.cancel();
      await returnOnline();
    } catch (error) {
      setNotice(String(error));
    }
  };
  const resign = async () => {
    if (!room) return;
    try {
      await client.request({ type: 'resign', roomId: room.roomId, turnId: room.turnId });
      setConfirm(false);
    } catch (error) {
      setNotice(String(error));
    }
  };
  const names = room
    ? (room.names.map(
        (name, i) => (i === online.self ? 'Você' : 'Adversário') + ' · ' + name.slice(-6),
      ) as [string, string])
    : undefined;
  if (screen === 'offline')
    return (
      <>
        <App createGame={createOffline} onExit={() => setConfirm(true)} muted={muted} />
        {confirm && (
          <Confirm
            title="Voltar ao menu?"
            text="A partida local será encerrada."
            onConfirm={() => {
              setConfirm(false);
              setScreen('menu');
            }}
            onCancel={() => setConfirm(false)}
          />
        )}
      </>
    );
  if (screen === 'online' && room && remote && room.status !== 'preparing')
    return (
      <>
        <App
          key={room.roomId}
          createGame={createOnline}
          muted={muted}
          playerNames={names}
          onAction={() => (room.status === 'ended' ? void returnOnline() : setConfirm(true))}
          actionLabel={room.status === 'ended' ? 'Voltar ao menu' : 'Desistir'}
          onExit={() => (room.status === 'ended' ? void returnOnline() : setConfirm(true))}
        />
        <div
          className={
            'online-state ' + (online.connection === 'online' ? 'connected' : 'reconnecting')
          }
          role="status"
          data-room={room.roomId}
          data-player={online.self}
        >
          {online.connection === 'online'
            ? room.computing
              ? 'Preparando tacada no servidor…'
              : !room.connected.every(Boolean)
                ? `Adversário desconectado · reconexão: ${Math.max(0, Math.ceil((Math.min(...room.reconnectUntil.filter((t): t is number => t !== null)) - performance.now() - client.serverOffset) / 1000))} s`
                : 'Partida online · relógio do servidor'
            : `Reconectando · tentativa ${online.attempt}/10`}
        </div>
        {(notice || online.error) && (
          <div className="online-error" role="alert">
            {notice ?? online.error}
            <button
              onClick={() => {
                setNotice(null);
                client.sync();
              }}
            >
              Sincronizar
            </button>
          </div>
        )}
        {(online.connection === 'error' || online.connection === 'replaced') && (
          <div className="online-retry">
            {online.connection === 'error' && (
              <button onClick={() => client.connect()}>Tentar reconectar</button>
            )}
            <button onClick={() => setExitLostSession(true)}>Voltar ao menu / nova sessão</button>
          </div>
        )}
        {exitLostSession && (
          <Confirm
            title="Abandonar esta sessão?"
            text="Isso não confirma um resultado no servidor. Se ele ainda estiver ativo, a regra de abandono continua valendo. Você perderá a recuperação desta sessão."
            onCancel={() => setExitLostSession(false)}
            onConfirm={() => {
              client.clearSession();
              setExitLostSession(false);
              setNotice(null);
              setScreen('menu');
            }}
          />
        )}
        {confirm && (
          <Confirm
            title="Desistir da partida?"
            text="A desistência confirmada pelo servidor dá a vitória ao adversário. O relógio continua correndo."
            onConfirm={() => void resign()}
            onCancel={() => setConfirm(false)}
          />
        )}
        {room.status === 'ended' && room.result?.winner === null && (
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="aborted-title">
            <div className="sheet">
              <h2 id="aborted-title">Partida encerrada sem vencedor</h2>
              <p>
                {room.result.reason === 'server_shutdown'
                  ? 'O servidor foi interrompido. Nenhuma derrota foi atribuída.'
                  : room.result.reason === 'cancelled'
                    ? 'Preparação cancelada.'
                    : 'A sala foi encerrada. Nenhuma vitória foi atribuída.'}
              </p>
              <button className="primary" onClick={() => void returnOnline()}>
                Voltar ao menu
              </button>
            </div>
          </div>
        )}
      </>
    );
  if (screen === 'online') {
    const waiting =
      online.queuedAt === null
        ? 0
        : Math.max(
            0,
            Math.floor((performance.now() + client.serverOffset - online.queuedAt) / 1000),
          );
    return (
      <main className="lobby">
        <section className="lobby-panel search" aria-live="polite">
          <div className="eyebrow">SINUCA 8 · MULTIPLAYER</div>
          <h1>
            {room
              ? 'Adversário encontrado'
              : online.queue
                ? 'Buscando adversário'
                : 'Conectando ao salão'}
          </h1>
          <p className="selected-table">{TABLES[room?.tableId ?? online.queue ?? tableId].name}</p>
          <p>
            {room
              ? 'Duas pessoas reais. Confirme a entrada para iniciar.'
              : online.queue
                ? `Aguardando outro jogador real · ${waiting} s`
                : 'Estabelecendo uma sessão de convidado segura.'}
          </p>
          <p className="connection-label">
            Conexão:{' '}
            {online.connection === 'online'
              ? 'conectada'
              : online.connection === 'retrying'
                ? `reconectando (${online.attempt}/10)`
                : online.connection === 'error'
                  ? 'indisponível'
                  : online.connection === 'replaced'
                    ? 'substituída por outra aba'
                    : 'conectando'}
          </p>
          {room && (
            <div className="ready-players">
              {room.names.map((name, i) => (
                <p key={name}>
                  {i === online.self ? 'Você' : name}:{' '}
                  {room.ready[i] ? 'pronto' : 'aguardando confirmação'}
                </p>
              ))}
            </div>
          )}
          {(notice || online.error) && (
            <p role="alert" className="error-text">
              {notice ?? online.error}
            </p>
          )}
          {room && (
            <button
              className="primary"
              disabled={room.ready[online.self!] || online.connection !== 'online'}
              onClick={() =>
                void client
                  .request({ type: 'ready', roomId: room.roomId, turnId: room.turnId })
                  .catch((e) => setNotice(String(e)))
              }
            >
              {room.ready[online.self!] ? 'Pronto · aguardando o adversário' : 'Entrar na mesa'}
            </button>
          )}
          <div className="menu-actions">
            <button onClick={() => void cancel()}>Cancelar busca</button>
            {online.connection === 'error' && (
              <button onClick={() => client.connect()}>Tentar novamente</button>
            )}
            {(online.connection === 'error' || online.connection === 'replaced') && (
              <button
                onClick={() => {
                  client.clearSession();
                  setNotice(null);
                  setScreen('menu');
                }}
              >
                Voltar ao menu / nova sessão
              </button>
            )}
          </div>
          <p className="menu-note">
            Sem adversário disponível, a busca permanece aberta. Nenhum bot é apresentado como
            jogador.
          </p>
        </section>
      </main>
    );
  }
  return (
    <main className="lobby">
      <div className="lobby-content">
        <header className="lobby-brand">
          <div className="eyebrow">O SALÃO ESTÁ ABERTO</div>
          <h1>
            SINUCA <span>8</span>
          </h1>
          <p>Escolha sua mesa. Prepare a próxima tacada.</p>
        </header>
        <section aria-labelledby="tables-title">
          <h2 id="tables-title">Duas mesas. Seu jogo.</h2>
          <div className="table-options">
            {Object.values(TABLES).map((table) => (
              <button
                type="button"
                key={table.id}
                className={'table-option' + (tableId === table.id ? ' selected' : '')}
                aria-pressed={tableId === table.id}
                onClick={() => setTableId(table.id)}
              >
                <div className={'table-preview ' + table.id} aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <b>8</b>
                </div>
                <strong>{table.name}</strong>
                <span>
                  {table.spec.length} × {table.spec.width} mm · desbloqueada
                </span>
              </button>
            ))}
          </div>
        </section>
        <div className="play-options">
          <button
            className="primary"
            onClick={() => {
              setOfflineTable(tableId);
              setScreen('offline');
              setNotice(null);
            }}
          >
            Jogar offline <span>Dois jogadores neste dispositivo</span>
          </button>
          <button
            onClick={() => {
              setScreen('online');
              setNotice(null);
              client.connect(tableId);
            }}
          >
            Jogar multiplayer <span>Encontre outra pessoa online</span>
          </button>
        </div>
        <section className="lobby-settings" aria-label="Configurações e créditos">
          <label>
            <input
              type="checkbox"
              checked={!muted}
              onChange={(e) => {
                setMuted(!e.target.checked);
                try {
                  localStorage.setItem('sinuca.muted', String(!e.target.checked));
                } catch {
                  /* Optional preference. */
                }
              }}
            />{' '}
            Áudio do jogo
          </label>
          <AudioCredits />
        </section>
        <p className="menu-note">
          Offline funciona sem servidor. Online usa convidados, sem cadastro, moedas ou apostas.
        </p>
      </div>
    </main>
  );
}
function Confirm({
  title,
  text,
  onConfirm,
  onCancel,
}: {
  title: string;
  text: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="sheet">
        <h2 id="confirm-title">{title}</h2>
        <p>{text}</p>
        <div className="menu-actions">
          <button autoFocus onClick={onCancel}>
            Continuar jogando
          </button>
          <button className="primary" onClick={onConfirm}>
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}
