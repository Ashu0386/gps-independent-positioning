import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    // Allow access through ngrok / Cloudflare Tunnel hostnames when testing on a phone
    allowedHosts: true,
  },
});
