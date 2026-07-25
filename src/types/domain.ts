export type View =
  | 'inbox'
  | 'priority'
  | 'support'
  | 'finance'
  | 'creators'
  | 'security'
  | 'archive'
  | 'trash'
  | 'sent'
  | 'drafts'
  | 'automations'
  | 'summaries'
  | 'accounts'
  | 'settings';

export type Theme = 'light' | 'dark';
export type RealtimeStatus = 'connecting' | 'connected' | 'degraded' | 'offline';
export type ToastTone = 'neutral' | 'success' | 'warning' | 'error';

export interface RuntimeConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  realtime: boolean;
  appUrl?: string;
  oauthCallbackUrl?: string;
  features: Record<string, boolean>;
}

export interface Session {
  access_token: string;
  user: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  };
}

export interface Folder {
  key: string;
  display_name: string;
  icon?: string;
  sort_order?: number;
  description?: string;
}

export interface Label {
  key: string;
  display_name: string;
  color?: string;
  folder_key?: string;
  description?: string;
  severity?: number;
  minimum_score?: number;
}

export interface Identity {
  id: string;
  email: string;
  display_name: string;
  provider: string;
  is_default: boolean;
  enabled: boolean;
  connected_account_id?: string | null;
}

export interface MailMeta {
  folders: Folder[];
  labels: Label[];
  identities: Identity[];
}

export interface MailMessage {
  id: string;
  resend_email_id?: string;
  sender: string;
  recipients: string[];
  reply_to?: string[];
  cc?: string[];
  bcc?: string[];
  subject: string | null;
  received_at: string;
  read_at: string | null;
  archived_at?: string | null;
  deleted_at?: string | null;
  folder_key?: string;
  primary_label_key?: string;
  primary_label_score?: number;
  label_scores?: Record<string, number>;
  priority?: number;
  quarantined?: boolean;
  has_attachments?: boolean;
  attachments?: Array<Record<string, unknown>>;
  ai_summary?: string | null;
  ai_reply_draft?: string | null;
  category?: string;
  thread_key?: string;
  text_body?: string | null;
  html_body?: string | null;
  headers?: Record<string, string>;
  attachment_security_status?: string;
  source_provider?: string;
  source_account_id?: string | null;
}

export interface OutboundMessage {
  id: string;
  identity_id?: string;
  to_addresses: string[];
  cc_addresses?: string[];
  bcc_addresses?: string[];
  subject: string;
  text_body?: string;
  html_body?: string;
  status: string;
  provider?: string;
  provider_message_id?: string;
  scheduled_at?: string;
  sent_at?: string;
  delivered_at?: string;
  opened_at?: string;
  clicked_at?: string;
  created_at: string;
  last_error?: string;
  last_error_code?: string;
}

export interface ConnectedAccount {
  id: string;
  provider: 'gmail' | 'microsoft' | 'imap';
  email: string;
  display_name: string;
  status: 'authorization_required' | 'pending_verification' | 'connected' | 'error' | 'disabled';
  sync_enabled: boolean;
  send_enabled: boolean;
  last_synced_at?: string | null;
  last_error?: string | null;
  created_at: string;
  provider_config?: Record<string, unknown>;
}

export interface Automation {
  id: string;
  name: string;
  description?: string;
  trigger_type: string;
  condition_config: Record<string, unknown>;
  actions: Array<Record<string, unknown>>;
  enabled: boolean;
  run_count?: number;
  success_count?: number;
  failure_count?: number;
  last_run_at?: string | null;
}

export interface SummarySubscription {
  id: string;
  recipient: string;
  frequency: string;
  local_time: string;
  timezone: string;
  enabled: boolean;
  ai_enabled: boolean;
  last_sent_at?: string | null;
  next_run_at?: string | null;
}

export interface StatusPayload {
  inboundTotal?: number;
  unread?: number;
  quarantined?: number;
  outboundQueued?: number;
  connectedAccounts?: number;
  openHealth?: number;
}

export interface BootstrapPayload {
  user: { id: string; email?: string; isPlatformAdmin?: boolean };
  meta: MailMeta;
  accounts: ConnectedAccount[];
  status: StatusPayload;
}

export type ModalName = 'auth' | 'compose' | 'account' | 'automation' | 'summary' | null;

export interface ComposePayload {
  mode: 'new' | 'reply' | 'reply-all' | 'forward';
  inboundId?: string;
  identity?: string;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  subject?: string;
  text?: string;
  replyAll?: boolean;
}

export interface ModalState {
  name: ModalName;
  payload?: Record<string, unknown> | ComposePayload;
}

export interface AppState {
  session: Session | null;
  ready: boolean;
  view: View;
  meta: MailMeta;
  messages: MailMessage[];
  outbound: OutboundMessage[];
  selected: MailMessage | null;
  accounts: ConnectedAccount[];
  automations: Automation[];
  summaries: SummarySubscription[];
  status: StatusPayload;
  loading: boolean;
  query: string;
  unreadOnly: boolean;
  theme: Theme;
  realtimeStatus: RealtimeStatus;
  modal: ModalState;
  recoveryMode: boolean;
}
