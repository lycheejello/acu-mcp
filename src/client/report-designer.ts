import 'dotenv/config';

function requireEnv(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Missing required environment variable: ${key}`);
  return val;
}

const baseUrl = requireEnv('ACU_BASE_URL');
const username = requireEnv('ACU_USERNAME');
const password = requireEnv('ACU_PASSWORD');
const tenant = process.env.ACU_TENANT ?? '';
const timeoutMs = parseInt(process.env.ACU_TIMEOUT_MS ?? '30000', 10);

const login = tenant ? `${username}@${tenant}` : username;
const basicAuth = 'Basic ' + Buffer.from(`${login}:${password}`).toString('base64');

export async function reportDesignerFetch(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const url = `${baseUrl}/${path}`;
  return fetch(url, {
    ...init,
    headers: {
      'Authorization': basicAuth,
      ...(init?.headers as Record<string, string> ?? {}),
    },
    signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
  });
}
