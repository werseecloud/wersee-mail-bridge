import { constantTimeTokenEquals } from './crypto.mjs';
import { basicCredentials, bearerToken } from './http.mjs';

export function isAdminRequest(request, config) {
  const token = bearerToken(request);
  return Boolean(
    token &&
    config.adminToken &&
    config.adminToken.length >= 32 &&
    constantTimeTokenEquals(token, config.adminToken),
  );
}

export function isInboxRequest(request, config) {
  const credentials = basicCredentials(request);
  return Boolean(
    credentials &&
    config.inboxUser &&
    config.inboxPassword &&
    config.inboxPassword.length >= 24 &&
    constantTimeTokenEquals(credentials.username, config.inboxUser) &&
    constantTimeTokenEquals(credentials.password, config.inboxPassword),
  );
}
