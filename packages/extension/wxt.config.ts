import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  manifest: ({ mode }) => {
    // Normal production `wxt build` excludes `debugger` permission completely.
    const devDebugger = mode === 'devdebugger';
    return {
      name: 'Privacy Browser Agent',
      description: 'Hybrid privacy-preserving browser agent',
      version: '0.0.0',
      action: {
        default_title: 'Open Privacy Browser Agent',
      },
      permissions: [
        'sidePanel',
        'storage',
        'scripting',
        'activeTab',
        'offscreen',
        ...(devDebugger ? ['debugger'] : []),
      ],
    };
  },
  vite: ({ mode }) => {
    const devDebugger = mode === 'devdebugger';
    return {
      define: {
        'import.meta.env.VITE_DEV_DEBUGGER': JSON.stringify(devDebugger ? 'true' : 'false'),
      },
    };
  },
});
