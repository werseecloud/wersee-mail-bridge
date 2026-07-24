export type MailAttachment = {
  filename: string;
  content: string;
  contentType?: string;
};

export type SmtpMail = {
  id: string;
  fromName: string;
  fromEmail: string;
  envelopeFrom: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string[];
  subject: string;
  text?: string | null;
  html?: string | null;
  headers?: Record<string, unknown>;
  attachments?: MailAttachment[];
};

const encoder = new TextEncoder();

function safeHeader(value: unknown, max = 998) {
  return String(value ?? "").replace(/[\r\n\0]+/g, " ").trim().slice(0, max);
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function utf8Base64(value: string) {
  return bytesToBase64(encoder.encode(value));
}

function wrapBase64(value: string) {
  return value.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function encodeHeader(value: string) {
  const clean = safeHeader(value);
  return /^[\x20-\x7E]*$/.test(clean) ? clean : `=?UTF-8?B?${utf8Base64(clean)}?=`;
}

function quoteFilename(value: string) {
  return safeHeader(value, 180).replace(/["\\]/g, "_") || "attachment";
}

function dotStuff(value: string) {
  return value.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
}

class LineConnection {
  protected buffer = "";
  protected decoder = new TextDecoder();
  constructor(protected conn: Deno.TlsConn) {}
  protected async readLine() {
    while (!this.buffer.includes("\r\n")) {
      const chunk = new Uint8Array(8192);
      const count = await this.conn.read(chunk);
      if (count === null) throw new Error("SMTP connection closed unexpectedly");
      this.buffer += this.decoder.decode(chunk.subarray(0, count), { stream: true });
      if (this.buffer.length > 2_000_000) throw new Error("SMTP response exceeded limit");
    }
    const index = this.buffer.indexOf("\r\n");
    const line = this.buffer.slice(0, index);
    this.buffer = this.buffer.slice(index + 2);
    return line;
  }
  protected async write(value: string) {
    await this.conn.write(encoder.encode(value));
  }
  close() { try { this.conn.close(); } catch { /* ignore */ } }
}

class SmtpClient extends LineConnection {
  static async connect(hostname: string, port: number) {
    const client = new SmtpClient(await Deno.connectTls({ hostname, port }));
    await client.response([220]);
    return client;
  }
  async response(expected: number[]) {
    const lines: string[] = [];
    let code = 0;
    while (true) {
      const line = await this.readLine();
      lines.push(line);
      const match = line.match(/^(\d{3})([ -])/);
      if (!match) continue;
      code = Number(match[1]);
      if (match[2] === " ") break;
    }
    if (!expected.includes(code)) throw Object.assign(new Error(`SMTP ${code}: ${lines.join(" | ").slice(0, 1500)}`), { smtpCode: code });
    return { code, lines };
  }
  async command(command: string, expected: number[]) {
    await this.write(`${command}\r\n`);
    return await this.response(expected);
  }
  async data(mime: string) {
    await this.write(`${dotStuff(mime)}\r\n.\r\n`);
    return await this.response([250]);
  }
}

function allowedCustomHeaders(headers: Record<string, unknown> | undefined) {
  const out: string[] = [];
  for (const [rawKey, rawValue] of Object.entries(headers ?? {})) {
    const key = safeHeader(rawKey, 80);
    if (!/^(?:X-[A-Za-z0-9-]+|In-Reply-To|References)$/i.test(key)) continue;
    const value = safeHeader(rawValue, 900);
    if (value) out.push(`${key}: ${encodeHeader(value)}`);
  }
  return out;
}

export function buildMime(mail: SmtpMail) {
  const mixed = `mixed_${crypto.randomUUID().replaceAll("-", "")}`;
  const alternative = `alt_${crypto.randomUUID().replaceAll("-", "")}`;
  const to = mail.to.map((value) => safeHeader(value)).join(", ");
  const cc = (mail.cc ?? []).map((value) => safeHeader(value)).join(", ");
  const replyTo = (mail.replyTo ?? []).map((value) => safeHeader(value)).join(", ");
  const lines = [
    `From: ${encodeHeader(mail.fromName)} <${safeHeader(mail.fromEmail)}>`,
    `To: ${to}`,
    ...(cc ? [`Cc: ${cc}`] : []),
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: ${encodeHeader(mail.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <mailbridge-${safeHeader(mail.id, 180)}@wersee.com>`,
    "MIME-Version: 1.0",
    "X-Wersee-Mail-Bridge: 2",
    ...allowedCustomHeaders(mail.headers),
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
    "",
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alternative}"`,
    "",
    `--${alternative}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(utf8Base64(mail.text ?? (mail.html ? String(mail.html).replace(/<[^>]+>/g, " ") : ""))),
    `--${alternative}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(utf8Base64(mail.html ?? `<pre>${safeHeader(mail.text ?? "")}</pre>`)),
    `--${alternative}--`,
  ];
  for (const attachment of mail.attachments ?? []) {
    const filename = quoteFilename(attachment.filename);
    lines.push(
      `--${mixed}`,
      `Content-Type: ${safeHeader(attachment.contentType ?? "application/octet-stream", 150)}; name="${filename}"`,
      `Content-Disposition: attachment; filename="${filename}"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(attachment.content),
    );
  }
  lines.push(`--${mixed}--`, "");
  return lines.join("\r\n");
}

export async function sendSmtp(options: {
  hostname?: string;
  port?: number;
  username: string;
  password: string;
  mail: SmtpMail;
}) {
  const hostname = options.hostname ?? "smtp.strato.de";
  const port = options.port ?? 465;
  const recipients = [...new Set([...(options.mail.to ?? []), ...(options.mail.cc ?? []), ...(options.mail.bcc ?? [])].map((value) => safeHeader(value)).filter(Boolean))];
  if (!recipients.length) throw Object.assign(new Error("SMTP recipient is missing"), { retryable: false });
  const mime = buildMime(options.mail);
  if (encoder.encode(mime).byteLength > 38_000_000) throw Object.assign(new Error("SMTP message exceeds bridge limit"), { retryable: false });
  const client = await SmtpClient.connect(hostname, port);
  try {
    await client.command("EHLO mailbridge.wersee.com", [250]);
    await client.command("AUTH LOGIN", [334]);
    await client.command(utf8Base64(options.username), [334]);
    await client.command(utf8Base64(options.password), [235]);
    await client.command(`MAIL FROM:<${safeHeader(options.mail.envelopeFrom)}>`, [250]);
    for (const recipient of recipients) await client.command(`RCPT TO:<${recipient}>`, [250, 251]);
    await client.command("DATA", [354]);
    const accepted = await client.data(mime);
    try { await client.command("QUIT", [221]); } catch { /* accepted */ }
    return { providerMessageId: `strato-smtp:${options.mail.id}`, metadata: { hostname, port, recipients: recipients.length, smtpCode: accepted.code } };
  } finally {
    client.close();
  }
}
