import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConnectionNotice } from '../src/ui/ConnectionNotice';
import { CommandRejectedError, isTurnSyncError } from '../src/network/commandError';

describe('sincronização silenciosa e erros reais', () => {
  it('não renderiza aviso quando não há erro e nunca pede sincronização manual', () => {
    expect(renderToStaticMarkup(createElement(ConnectionNotice, { message: null }))).toBe('');
    const html = renderToStaticMarkup(
      createElement(ConnectionNotice, { message: 'Posição inválida.', onDismiss: () => {} }),
    );
    expect(html).toContain('Posição inválida.');
    expect(html).toContain('Fechar');
    expect(html).not.toContain('Sincronizar');
  });

  it('mantém falhas de conexão visíveis sem um botão que não pode repará-las', () => {
    const html = renderToStaticMarkup(
      createElement(ConnectionNotice, { message: 'Sessão expirada.' }),
    );
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('<button');
  });

  it('silencia somente rejeições identificadas como troca de vez, sem confundir outros erros', () => {
    expect(isTurnSyncError(new CommandRejectedError('STALE_TURN', 'old input'))).toBe(true);
    expect(isTurnSyncError(new CommandRejectedError('NOT_YOUR_TURN', 'wait'))).toBe(false);
    expect(isTurnSyncError(new Error('STALE_TURN'))).toBe(false);
  });
});
