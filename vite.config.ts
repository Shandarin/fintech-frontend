import { createLogger, defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import {readMarketToken,marketAccessPlugin,authorizeMarketProxy,guardMarketSocket} from './scripts/market-proxy.mjs';
const proxy = (token: string, target: string) => {
  const websocketTarget = target.replace(/^http/, 'ws');
  return {
    '/market-ws/': { target: websocketTarget, ws: true, configure: guardMarketSocket, rewrite: (path: string) => path.replace(/^\/market-ws\//, '/ws/') },
    '/market-api/': { configure: (upstream: any) => authorizeMarketProxy(upstream, token), target, rewrite: (path: string) => path.replace(/^\/market-api\//, '/api/') },
    '/today-api/': { target: 'http://127.0.0.1:8085', rewrite: (path: string) => path.replace(/^\/today-api\//, '/') },
    '/api/': { target },
    '/graphql': { target },
    '/ws/': { target: websocketTarget, ws: true },
  };
};
const logger=createLogger();
for(const method of ['info','warn','warnOnce','error'] as const){
  const original=logger[method].bind(logger);
  logger[method]=(message,options)=>original(message.replace(/([?&]ticket=)[^&\s]+/g,'$1[REDACTED]'),options);
}
export default defineConfig(({mode})=>{
  const env = { ...loadEnv(mode, process.cwd(), ['MARKET_', 'FINTECH_BACKEND_']), ...process.env };
  const backend = new URL(env.FINTECH_BACKEND_URL || 'http://127.0.0.1:8080');
  if (!['http:', 'https:'].includes(backend.protocol) || backend.href !== backend.origin + '/') {
    throw new Error('FINTECH_BACKEND_URL must be an HTTP(S) origin without a path or credentials.');
  }
  const token = readMarketToken(env);
  const routes = proxy(token, backend.origin);
  return {
    customLogger: logger,
    plugins: [react(), tailwindcss(), marketAccessPlugin(token)],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    base: './',
    server: { port: 5173, proxy: routes },
    preview: { port: 5173, proxy: routes },
    build: { target: 'es2022' },
  };
});
