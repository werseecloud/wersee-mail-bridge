/**
 * Narrow database type map generated from the live Wersee Supabase schema.
 * It intentionally includes only tables consumed by the static mail client.
 */
export interface Database {
  public: {
    Tables: {
      resend_inbound_emails: {
        Row: {
          id: string;
          owner_user_id: string;
          sender: string;
          recipients: string[];
          subject: string | null;
          received_at: string;
          read_at: string | null;
          folder_key: string | null;
          primary_label_key: string | null;
          primary_label_score: number | null;
          quarantined: boolean;
          has_attachments: boolean;
          ai_summary: string | null;
          ai_reply_draft: string | null;
        };
      };
      mail_bridge_outbound_messages: {
        Row: {
          id: string;
          created_by: string;
          subject: string;
          status: string;
          provider: string | null;
          sent_at: string | null;
          delivered_at: string | null;
        };
      };
      mail_bridge_ai_jobs: {
        Row: {
          id: string;
          owner_user_id: string;
          job_type: string;
          status: string;
          error: string | null;
        };
      };
      mail_bridge_automation_runs: {
        Row: {
          id: string;
          owner_user_id: string;
          status: string;
          error: string | null;
        };
      };
      mail_bridge_summary_runs: {
        Row: {
          id: string;
          owner_user_id: string;
          status: string;
          subject: string | null;
        };
      };
    };
  };
}
