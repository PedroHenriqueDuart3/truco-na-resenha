/**
 * Descobre o IP real do cliente sem confiar em dados que ele mesmo pode forjar.
 *
 * Proxies ACRESCENTAM endereços ao fim do X-Forwarded-For; tudo o que vem antes foi
 * enviado pelo cliente. Por isso a contagem é feita de trás para frente, e só quando
 * o operador declara que existe proxy na frente do servidor.
 */
import { isIP } from 'node:net';

export interface ClientIpOptions {
  /** Cabeçalho que o provedor sempre sobrescreve (ex.: cf-connecting-ip). Tem prioridade. */
  ipHeader: string | null;
  /** Quantos proxies confiáveis existem na frente do servidor (0 = nenhum). */
  trustProxy: number;
}

type Headers = Record<string, string | string[] | undefined>;

const valid = (value: string | undefined): string | null => {
  const ip = value?.trim();
  return ip && isIP(ip) ? ip : null;
};

export function clientIp(headers: Headers, address: string, { ipHeader, trustProxy }: ClientIpOptions): string {
  if (ipHeader) {
    const raw = headers[ipHeader.toLowerCase()];
    const ip = typeof raw === 'string' ? valid(raw) : null;
    if (ip) return ip;
  }
  if (trustProxy > 0) {
    const raw = headers['x-forwarded-for'];
    const chain = (Array.isArray(raw) ? raw.join(',') : (raw ?? '')).split(',');
    const ip = valid(chain[chain.length - trustProxy]);
    if (ip) return ip;
  }
  return address;
}
