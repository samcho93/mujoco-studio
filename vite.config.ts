import { defineConfig, type Plugin } from 'vite';


// 개발 서버(npm run dev / MuJoCoStudio.bat)를 띄우면 같은 프로세스 안에서 Claude Code 연결(tools/ai-bridge.mjs)도 시작 — 별도 창 없음.
// 끄려면 환경 변수 MJS_NO_AI=1
function aiBridge(): Plugin {
  return {
    name: 'mjs-ai-bridge',
    apply: 'serve',
    async configureServer() {
      if (process.env.MJS_NO_AI) return;
      const url = new URL('./tools/ai-bridge.mjs', import.meta.url).href;
      try { await import(/* @vite-ignore */ url); } catch (e: any) { console.log('[AI] 연결을 시작하지 못했습니다: ' + (e?.message ?? e)); }
    },
  };
}

export default defineConfig({
  // relative base so the build works on GitHub Pages (/<repo>/) and any static host
  base: './',
  plugins: [aiBridge()],
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  server: { port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
