const injected = window.__WERSEE_MAIL_CONFIG__ ?? {};
const supabaseUrl = (injected.supabaseUrl || '__SUPABASE_URL__').trim();
const publishableKey = (injected.supabasePublishableKey || '__SUPABASE_PUBLISHABLE_KEY__').trim();
if (!window.supabase)
    throw new Error('Supabase browser client failed to load');
if (!supabaseUrl.startsWith('https://') || supabaseUrl.includes('__SUPABASE_'))
    throw new Error('Supabase URL is not configured');
if (!publishableKey || publishableKey.includes('__SUPABASE_'))
    throw new Error('Supabase publishable key is not configured');
export const runtimeConfig = {
    supabaseUrl,
    supabasePublishableKey: publishableKey,
    realtime: true,
    appUrl: window.location.origin,
    oauthCallbackUrl: `${window.location.origin}/auth/callback`,
    features: {
        sending: true,
        replies: true,
        drafts: true,
        accounts: true,
        automations: true,
        summaries: true,
        ai: true,
        attachments: true,
    },
};
export const supabase = window.supabase.createClient(supabaseUrl, publishableKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
    },
    realtime: { params: { eventsPerSecond: 10 } },
});
function functionUrl(action) {
    return `${supabaseUrl.replace(/\/$/, '')}/functions/v1/mail-bridge-app-api?action=${encodeURIComponent(action)}`;
}
async function authHeaders(session) {
    const active = session ?? (await supabase.auth.getSession()).data.session;
    if (!active?.access_token)
        throw new Error('Your session expired. Sign in again.');
    return {
        Authorization: `Bearer ${active.access_token}`,
        apikey: publishableKey,
        'Content-Type': 'application/json',
    };
}
export async function api(action, init = {}, session) {
    const response = await fetch(functionUrl(action), {
        ...init,
        headers: { ...(await authHeaders(session)), ...(init.headers ?? {}) },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
        const message = typeof payload?.error === 'string' ? payload.error : `Request failed (${response.status})`;
        throw new Error(message.replaceAll('_', ' '));
    }
    return payload;
}
export async function uploadOutboundAttachment(messageId, file) {
    const extension = file.name.includes('.')
        ? file.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '').slice(0, 12)
        : undefined;
    const storagePath = `${messageId}/${crypto.randomUUID()}${extension ? `.${extension}` : ''}`;
    const { error } = await supabase.storage
        .from('mail-bridge-outbound-attachments')
        .upload(storagePath, file, {
        contentType: file.type || 'application/octet-stream',
        cacheControl: '0',
        upsert: false,
    });
    if (error)
        throw error;
    await api('register_attachment', {
        method: 'POST',
        body: {
            outboundMessageId: messageId,
            filename: file.name,
            contentType: file.type || 'application/octet-stream',
            sizeBytes: file.size,
            storageBucket: 'mail-bridge-outbound-attachments',
            storagePath,
        },
    });
}
//# sourceMappingURL=supabase.js.map