// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import icon from 'astro-icon';

// https://astro.build/config
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  output: 'static',
  integrations: [react(), icon()],
  vite: {
    plugins: [tailwindcss()],
  },
});
