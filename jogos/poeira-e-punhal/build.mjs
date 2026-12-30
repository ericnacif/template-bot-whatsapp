// Gera poeira-e-punhal.html: um único arquivo, sem dependências externas.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'iife', minify: true, target: 'es2022', write: false });
const js = r.outputFiles[0].text.replaceAll('</script', '<\\/script');
writeFileSync('poeira-e-punhal.html', readFileSync('src/index.html', 'utf8').replace('<!--JS-->', () => `<script>${js}</script>`));
console.log(`poeira-e-punhal.html: ${(js.length / 1024).toFixed(0)} KB`);
