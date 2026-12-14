import { parsePackageHealth } from '@privacy-agent/core';

const statusEl = document.getElementById('core-status');

if (statusEl) {
  const health = parsePackageHealth({ package: '@privacy-agent/core', ready: true });
  statusEl.textContent = `${health.package}: ${health.ready ? 'ok' : 'not ready'}`;
}
