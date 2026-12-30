// Without these values the iPhone app opens with no NoteHub account, sync or AI, and nothing warns about it.
import { loadEnv } from 'vite';

const env = loadEnv('production', process.cwd(), 'VITE_');
const missing = ['VITE_API_ORIGIN', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'].filter((name) => !env[name]);
if (missing.length && process.env.NOTEHUB_LOCAL_ONLY !== '1') {
  console.error(`Missing ${missing.join(', ')}. Set them in .env.production.local, or use NOTEHUB_LOCAL_ONLY=1 for an app without account or AI.`);
  process.exit(1);
}
if (env.VITE_API_ORIGIN && !env.VITE_API_ORIGIN.startsWith('https://')) {
  console.error('VITE_API_ORIGIN must be the HTTPS address of the AI server in .env.production.local.');
  process.exit(1);
}
