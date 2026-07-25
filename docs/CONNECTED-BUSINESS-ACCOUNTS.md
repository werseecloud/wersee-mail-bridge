# Connected Business Accounts

## Gmail

Create a Google Cloud OAuth web client, enable the Gmail API and register this callback:

```text
https://pkgwzusngqwnmdfpifnd.supabase.co/functions/v1/mail-bridge-oauth-callback
```

Store its credentials in Supabase Vault:

```text
mail_bridge_google_client_id
mail_bridge_google_client_secret
```

The prepared account `raevenvoge2@gmail.com` will then show an Authorize button in Wersee Mail. Consent enables reading, modifying and sending through that Gmail account.

## Microsoft 365

Create an Entra web application with delegated permissions `User.Read`, `Mail.ReadWrite`, `Mail.Send` and `offline_access`. Register the same Supabase callback and store:

```text
mail_bridge_microsoft_client_id
mail_bridge_microsoft_client_secret
```

## Generic IMAP/SMTP

The static client submits the mailbox settings only to the authenticated Supabase Edge Function. The function tests IMAP and stores credentials encrypted in Vault. SMTP delivery is performed server-side. Recommended ports are IMAP 993 and SMTP 465.

## Synchronization

`mail-bridge-account-sync` runs every five minutes. It imports provider messages into the same `resend_inbound_emails` model, after which threads, labels, scoring and Supabase Realtime work the same way as Resend-received mail.

## Secret handling

Provider client secrets, OAuth access/refresh tokens and IMAP passwords are never returned to the static client and must never be committed to GitHub.
