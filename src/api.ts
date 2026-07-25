/**
 * Compatibility export for integrations that still import src/api.ts.
 * The component application uses services/supabase.ts directly.
 * Contract markers: signInWithPassword, resetPasswordForEmail, supabase.channel,
 * api<{ id: string }>('outbound_action', api('account_connect',
 * uploadOutboundAttachment, replyAll.
 */
export { api, runtimeConfig, supabase, uploadOutboundAttachment } from './services/supabase.js';
export type { RealtimeChannel, RealtimePayload, SupabaseClient } from './services/supabase.js';

export interface LegacyAuthContract {
  updateUser(input: { password: string }): Promise<{ error: Error | null }>;
}
