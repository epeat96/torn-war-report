// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import icon from 'astro-icon';

const isMockTornApi = process.env.TORN_MOCK_API === '1';
const parsedMockPort = Number.parseInt(process.env.MOCK_TORN_PORT ?? '4399', 10);
const mockTornPort = Number.isSafeInteger(parsedMockPort) && parsedMockPort > 0 ? parsedMockPort : 4399;

// https://astro.build/config
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  output: 'static',
  integrations: [react(), icon()],
  vite: {
    plugins: [tailwindcss()],
    ...(isMockTornApi
      ? {
          define: {
            'import.meta.env.PUBLIC_TORN_API_ORIGIN': JSON.stringify('/__mock_torn_api'),
          },
          server: {
            proxy: {
              '/__mock_torn_api': {
                target: `http://127.0.0.1:${mockTornPort}`,
                changeOrigin: false,
                headers: {
                  'x-mock-api-prefix': '/__mock_torn_api',
                },
                rewrite: (path) => path.replace(/^\/__mock_torn_api/, ''),
              },
            },
          },
        }
      : {}),
  },
});
