import { bearerToken } from './http.mjs';
import { supabaseRequest } from './supabase.mjs';

function publishableKey(config) {
  const value = config.supabasePublishableKey;
  if (!value) throw Object.assign(new Error('SUPABASE_PUBLISHABLE_KEY is not configured'), { status: 503 });
  return value;
}

export async function getAuthenticatedUser(request, config) {
  const token = bearerToken(request);
  if (!token) throw Object.assign(new Error('Authentication required'), { status: 401 });
  const response = await fetch(new URL('/auth/v1/user', `${config.supabaseUrl.replace(/\/$/, '')}/`), {
    headers: {
      apikey: publishableKey(config),
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.id) throw Object.assign(new Error('Invalid Supabase session'), { status: 401 });
  return { token, user: data };
}

export async function requireMailAdmin(request, config) {
  const auth = await getAuthenticatedUser(request, config);
  const rows = await supabaseRequest(
    config,
    `/rest/v1/resend_inbox_admins?select=user_id&user_id=eq.${encodeURIComponent(auth.user.id)}&limit=1`,
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    throw Object.assign(new Error('Mail admin access required'), { status: 403 });
  }
  return auth;
}
