import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  manifest: {
    name: 'Privacy Browser Agent',
    description: 'Hybrid privacy-preserving browser agent (Phase 0 skeleton)',
    version: '0.0.0',
    permissions: ['sidePanel', 'storage', 'scripting', 'activeTab', 'offscreen'],
  },
});
