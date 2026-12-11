import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const port = Number.parseInt(env.VITE_PORT || '5174', 10);

  return {
    server: {
      port,
      strictPort: true,
    },
  };
});
