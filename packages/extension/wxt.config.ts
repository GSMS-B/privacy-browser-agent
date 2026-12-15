import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  manifest: ({ mode }) => {
    // Normal production `wxt build` excludes `debugger` and `downloads` permissions completely.
    const devTools = mode === 'devdebugger';
    return {
      name: devTools ? 'Privacy Browser Agent (Dev Debug)' : 'Privacy Browser Agent',
      description: devTools
        ? 'DEV build (P4 Providers): includes debugger AXTree + Downloads debug bundle export'
        : 'Hybrid privacy-preserving browser agent (P4 Providers)',
      version: '0.4.0',
      action: {
        default_title: devTools
          ? 'Open Privacy Browser Agent (Dev Debug)'
          : 'Open Privacy Browser Agent',
      },
      permissions: [
        'sidePanel',
        'storage',
        'scripting',
        'activeTab',
        'offscreen',
        ...(devTools ? ['debugger', 'downloads'] : []),
      ],
      optional_host_permissions: ['http://localhost/*', 'http://127.0.0.1/*', 'http://[::1]/*'],
    };
  },
  vite: ({ mode }) => {
    const devTools = mode === 'devdebugger';
    return {
      define: {
        'import.meta.env.VITE_DEV_DEBUGGER': JSON.stringify(devTools ? 'true' : 'false'),
      },
    };
  },
});
