import { defineConfig } from '@playwright/test'

const host = (port: number) => `http://127.0.0.1:${port}`
const authEnv = {
  VITE_SUPABASE_URL: 'https://next-role-auth.invalid',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'synthetic-e2e-key',
}

export default defineConfig({
  testDir: './e2e',
  use: { viewport: { width: 375, height: 720 } },
  projects: [
    { name: 'demo', testMatch: '**/applications.spec.ts', use: { baseURL: host(5178) } },
    { name: 'link', testMatch: '**/oauth.spec.ts', use: { baseURL: host(5179) } },
    { name: 'calendar', testMatch: '**/calendar.spec.ts', use: { baseURL: host(5181) } },
    { name: 'enabled', testMatch: ['**/oauth.spec.ts', '**/external-ai.spec.ts'], use: { baseURL: host(5180) } },
  ],
  webServer: [
    { command: 'pnpm dev --mode demo --port 5178 --strictPort --bypass-lock', url: host(5178), reuseExistingServer: false },
    { command: 'pnpm dev --mode e2e-link --port 5179 --strictPort --bypass-lock', url: host(5179), reuseExistingServer: false,
      env: { ...authEnv, VITE_GITHUB_AUTH_MODE: 'link' } },
    { command: 'pnpm dev --mode e2e-calendar --port 5181 --strictPort --bypass-lock', url: host(5181), reuseExistingServer: false,
      env: { ...authEnv, VITE_GITHUB_AUTH_MODE: 'off', VITE_CALENDAR_APP_ORIGIN: host(5181) } },
    { command: 'pnpm dev --mode e2e-enabled --port 5180 --strictPort --bypass-lock', url: host(5180), reuseExistingServer: false,
      env: { ...authEnv, VITE_GITHUB_AUTH_MODE: '', VITE_NEXT_ROLE_AI_ENABLED: 'true' } },
  ],
})
