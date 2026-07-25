export function formatDate(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function formatDateTime(value?: string | null): string {
  if (!value) return 'Not yet';
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function initials(value: string): string {
  const clean = value.replace(/<[^>]+>/g, '').replace(/["']/g, '').trim();
  return clean.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '@';
}

export function senderName(sender: string): string {
  return sender.replace(/<[^>]+>/g, '').replace(/["']/g, '').trim() || sender;
}

export function emailAddress(value: string): string {
  return value.match(/<([^>]+)>/)?.[1]?.trim() || value.trim();
}

export function firstName(email?: string): string {
  return email?.split('@')[0]?.replace(/[._-]+/g, ' ') || 'there';
}

export function truncate(value: string | null | undefined, length = 118): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}
