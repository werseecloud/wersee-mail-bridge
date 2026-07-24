# Rollback

The normal production owner is the Supabase mail backend. Vercel is only the control plane.

1. Keep `BRIDGE_MODE=control_plane` on Vercel.
2. Disable or roll back only the new Vercel deployment when its operational UI is unhealthy; this does not stop Supabase mail delivery.
3. For a Supabase delivery incident, disable the affected destination or worker through the protected admin path rather than deleting jobs.
4. Leave the active Resend receiving webhook, Sending configuration and DNS records unchanged unless a documented provider cutover is being performed.
5. Do not delete delivery jobs, archive records, quarantine records or audit rows; they provide idempotency and incident evidence.
6. Inspect Supabase Edge Function logs, mail-bridge health events and delivery-job errors using IDs and timestamps only.
7. Rotate any potentially exposed secret immediately and replace it in Supabase Vault or encrypted Vercel variables.
8. Enable Vercel `cutover` mode only during an approved disaster-recovery event and never while the Supabase webhook remains active.
