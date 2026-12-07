import { describe, expect, it, vi } from 'vitest';
import { ActivityLease, ACTIVITY_INTERVAL_MS } from '../src/activity';
import { INACTIVITY_TIMEOUT_MS, MatchBackend } from '../src/backend';

describe('atividade de partidas no Container', () => {
  it('mantém partidas por mais de dois minutos, sobrevive à recriação do DO e deixa o servidor vazio dormir', async () => {
    let now = 0,
      alarm: number | null = null,
      activity = true,
      lastWake = 0;
    const storage = {
      getAlarm: async () => alarm,
      setAlarm: vi.fn(async (at: number | Date) => {
        alarm = Number(at);
      }),
    };
    const active = vi.fn(async () => activity);
    await new ActivityLease(storage, active, () => now).ensure();
    for (let i = 0; i < 20; i++) {
      now += ACTIVITY_INTERVAL_MS;
      expect(now - lastWake).toBeLessThan(INACTIVITY_TIMEOUT_MS);
      expect(alarm).toBe(now);
      alarm = null; // consumed durable alarm; a fresh DO instance can handle it
      lastWake = now;
      await new ActivityLease(storage, active, () => now).alarm();
    }
    expect(now).toBe(600000);
    activity = false;
    now += ACTIVITY_INTERVAL_MS;
    alarm = null;
    await new ActivityLease(storage, active, () => now).alarm();
    expect(alarm).toBeNull(); // no recurring idle bill, process can now sleep
  });

  it('não adia um alarme existente e não renova falhas indefinidamente', async () => {
    const storage = { getAlarm: vi.fn(async () => 1234), setAlarm: vi.fn(async () => {}) };
    const lease = new ActivityLease(storage, async () => {
      throw Error('probe');
    });
    await lease.ensure();
    expect(storage.setAlarm).not.toHaveBeenCalled();
    await expect(lease.alarm()).rejects.toThrow('probe');
    expect(storage.setAlarm).not.toHaveBeenCalled();
  });

  it('consulta sockets e salas, sem iniciar um Container parado ou contar sessões antigas', async () => {
    const fetch = vi.fn(async () =>
      Response.json({ connections: 2, activeRooms: 0, sessions: 99 }),
    );
    const runtime = {
      running: false,
      getTcpPort: () => ({ fetch }),
      start: vi.fn(),
      images: {},
      setInactivityTimeout: vi.fn(),
    };
    const backend = new MatchBackend(
      runtime as unknown as Container,
      'https://example.com',
      async () => {},
    );
    expect(await backend.hasActivity()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    runtime.running = true;
    expect(await backend.hasActivity()).toBe(true);
    fetch.mockResolvedValueOnce(Response.json({ connections: 0, activeRooms: 1 }));
    expect(await backend.hasActivity()).toBe(true); // disconnect grace
    fetch.mockResolvedValueOnce(Response.json({ connections: 0, activeRooms: 0, sessions: 99 }));
    expect(await backend.hasActivity()).toBe(false);
    fetch.mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(backend.hasActivity()).rejects.toThrow('Invalid activity');
    fetch.mockResolvedValueOnce(new Response('down', { status: 503 }));
    await expect(backend.hasActivity()).rejects.toThrow('Activity probe failed');
    expect(runtime.start).not.toHaveBeenCalled();
  });
});
