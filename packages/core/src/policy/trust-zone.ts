import type { TrustZone } from '../contracts/privacy';

export interface ClassifyTrustZoneOptions {
  isPaidTier?: boolean | undefined;
  trustedLanHosts?: string[] | undefined;
}

export interface TrustZoneClassification {
  trustZone: TrustZone;
  hostname: string;
  isTrustedLanHost: boolean;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0:0:0:0:0:0:0:1']);

function normalizeHostname(raw: string): string {
  const lower = raw.trim().toLowerCase();
  return lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
}

/** Pure ES2022 hostname parser for http(s) endpoint URLs without relying on DOM URL globals. */
function extractEndpointHostname(endpointUrl: string): string {
  const match = /^https?:\/\/([^/?#]+)/i.exec(endpointUrl.trim());
  if (!match || !match[1]) {
    return '';
  }
  const authorityWithAuth = match[1];
  const atIndex = authorityWithAuth.lastIndexOf('@');
  const hostPort = atIndex >= 0 ? authorityWithAuth.slice(atIndex + 1) : authorityWithAuth;
  if (!hostPort) {
    return '';
  }
  if (hostPort.startsWith('[')) {
    const closeIdx = hostPort.indexOf(']');
    if (closeIdx < 0) {
      return '';
    }
    return normalizeHostname(hostPort.slice(1, closeIdx));
  }
  const colonIdx = hostPort.indexOf(':');
  const rawHost = colonIdx >= 0 ? hostPort.slice(0, colonIdx) : hostPort;
  return normalizeHostname(rawHost);
}

function isPrivateOrLanHostname(host: string): boolean {
  if (!host) {
    return false;
  }
  if (
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    host.endsWith('.internal') ||
    host.endsWith('.home') ||
    !host.includes('.')
  ) {
    return !host.includes(':');
  }
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4Match) {
    return false;
  }
  const a = Number(ipv4Match[1]);
  const b = Number(ipv4Match[2]);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Classifies destination trust zone solely from endpoint URL hostname (never provider brand).
 * Unparseable URLs fail closed to CLOUD_FREE.
 */
export function classifyTrustZone(
  endpointUrl: string,
  options: ClassifyTrustZoneOptions = {},
): TrustZoneClassification {
  const hostname = extractEndpointHostname(endpointUrl);

  if (!hostname) {
    return { trustZone: 'CLOUD_FREE', hostname: '', isTrustedLanHost: false };
  }

  if (LOOPBACK_HOSTS.has(hostname)) {
    return { trustZone: 'LOCAL_LOOPBACK', hostname, isTrustedLanHost: false };
  }

  if (isPrivateOrLanHostname(hostname)) {
    const trustedSet = new Set(
      (options.trustedLanHosts ?? []).map((item) => normalizeHostname(item)),
    );
    return {
      trustZone: 'LOCAL_NETWORK',
      hostname,
      isTrustedLanHost: trustedSet.has(hostname),
    };
  }

  return {
    trustZone: options.isPaidTier ? 'CLOUD_PAID' : 'CLOUD_FREE',
    hostname,
    isTrustedLanHost: false,
  };
}
