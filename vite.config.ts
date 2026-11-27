import { defineConfig } from 'vite';

// Static site build for Cloudflare Pages (output: dist/).
export default defineConfig({
    build: {
        outDir: 'dist',
        emptyOutDir: true
    }
});
