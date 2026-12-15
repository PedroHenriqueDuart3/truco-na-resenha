import { describe, expect, it } from 'vitest';
import { io as connect } from 'socket.io-client';
import { EV } from '@truco/shared';
import { clientIp } from '../src/security/clientIp';
import { startServer, waitFor } from './support';

const none = { ipHeader: null, trustProxy: 0 };

describe('IP do cliente', () => {
  it('sem proxy declarado, ignora cabeçalhos enviados pelo cliente', () => {
    expect(clientIp({ 'x-forwarded-for': '1.1.1.1', 'cf-connecting-ip': '2.2.2.2' }, '9.9.9.9', none)).toBe('9.9.9.9');
  });

  it('com proxies, conta de trás para frente e descarta a parte forjável', () => {
    const headers = { 'x-forwarded-for': '6.6.6.6, 203.0.113.7, 10.0.0.1' };
    expect(clientIp(headers, '127.0.0.1', { ipHeader: null, trustProxy: 1 })).toBe('10.0.0.1');
    expect(clientIp(headers, '127.0.0.1', { ipHeader: null, trustProxy: 2 })).toBe('203.0.113.7');
  });

  it('cadeia menor que o esperado ou valor inválido cai no endereço da conexão', () => {
    expect(clientIp({ 'x-forwarded-for': '1.1.1.1' }, '9.9.9.9', { ipHeader: null, trustProxy: 3 })).toBe('9.9.9.9');
    expect(clientIp({ 'x-forwarded-for': 'lixo' }, '9.9.9.9', { ipHeader: null, trustProxy: 1 })).toBe('9.9.9.9');
    expect(clientIp({}, '9.9.9.9', { ipHeader: 'cf-connecting-ip', trustProxy: 0 })).toBe('9.9.9.9');
  });

  it('o cabeçalho do provedor tem prioridade, sem diferenciar maiúsculas', () => {
    const headers = { 'cf-connecting-ip': '2001:db8::1', 'x-forwarded-for': '1.1.1.1' };
    expect(clientIp(headers, '9.9.9.9', { ipHeader: 'CF-Connecting-IP', trustProxy: 1 })).toBe('2001:db8::1');
  });

  it('trocar o X-Forwarded-For não burla o limite de conexões por IP', async () => {
    const { server, url } = await startServer({ maxConnectionsPerIp: 2 });
    const errors: string[] = [];
    const sockets = ['1.1.1.1', '2.2.2.2', '3.3.3.3'].map((ip) => {
      const s = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'x-forwarded-for': ip } });
      s.on(EV.error, (e: { code: string }) => errors.push(e.code));
      return s;
    });
    await waitFor(() => errors.length > 0, 3000, 'limite por IP');
    expect(errors).toEqual(['RATE_LIMITED']);
    for (const s of sockets) s.disconnect();
    await server.stop({ persist: false });
  });
});
