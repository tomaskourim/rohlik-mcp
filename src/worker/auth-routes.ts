import { Hono } from 'hono';
import type { Env, OAuthClient, OAuthToken, OAuthAuthCode } from './types.js';
import { ClientStore, TokenStore, AuthCodeStore, CredentialStore, hashCredentials } from './kv-stores.js';
import { renderAuthPage } from './auth-page.js';
import { RohlikAPI } from '../rohlik-api.js';

const auth = new Hono<{ Bindings: Env }>();

// Helper to get the issuer URL
function getIssuer(c: { env: Env; req: { url: string } }): string {
  if (c.env.BASE_URL) return c.env.BASE_URL;
  const url = new URL(c.req.url);
  return `${url.protocol}//${url.host}`;
}

// ─── OAuth Authorization Server Metadata (RFC 8414) ─────────────────────────

auth.get('/.well-known/oauth-authorization-server', (c) => {
  const issuer = getIssuer(c);
  return c.json({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`,
    revocation_endpoint: `${issuer}/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['client_secret_post'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['mcp'],
  });
});

// ─── Protected Resource Metadata (RFC 9728) ─────────────────────────────────

auth.get('/.well-known/oauth-protected-resource', (c) => {
  const issuer = getIssuer(c);
  return c.json({
    resource: issuer,
    authorization_servers: [issuer],
    bearer_methods_supported: ['header'],
    scopes_supported: ['mcp'],
  });
});

// ─── Dynamic Client Registration (RFC 7591) ─────────────────────────────────

auth.post('/register', async (c) => {
  const body = await c.req.json<{
    redirect_uris?: string[];
    client_name?: string;
  }>().catch(() => ({}));

  if (!body.redirect_uris || body.redirect_uris.length === 0) {
    return c.json({ error: 'invalid_client_metadata', error_description: 'redirect_uris is required' }, 400);
  }

  const clientId = crypto.randomUUID();
  const clientSecret = crypto.randomUUID();

  const client: OAuthClient = {
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uris: body.redirect_uris,
    client_name: body.client_name,
    created_at: Date.now(),
  };

  const store = new ClientStore(c.env.OAUTH_CLIENTS);
  await store.put(client);

  return c.json({
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uris: body.redirect_uris,
    client_name: body.client_name,
    token_endpoint_auth_method: 'client_secret_post',
  }, 201);
});

// ─── Authorization Endpoint ─────────────────────────────────────────────────

auth.get('/authorize', async (c) => {
  const { client_id, redirect_uri, state, code_challenge, code_challenge_method, response_type } = c.req.query();

  if (response_type && response_type !== 'code') {
    return c.json({ error: 'unsupported_response_type' }, 400);
  }

  if (!client_id || !redirect_uri) {
    return c.json({ error: 'invalid_request', error_description: 'client_id and redirect_uri are required' }, 400);
  }

  const store = new ClientStore(c.env.OAUTH_CLIENTS);
  const client = await store.get(client_id);
  if (!client) {
    return c.json({ error: 'invalid_client', error_description: 'Unknown client_id' }, 400);
  }

  if (!client.redirect_uris.includes(redirect_uri)) {
    return c.json({ error: 'invalid_request', error_description: 'redirect_uri not registered' }, 400);
  }

  return c.html(renderAuthPage({
    client_id,
    redirect_uri,
    state,
    code_challenge,
    code_challenge_method,
  }));
});

auth.post('/authorize', async (c) => {
  const body = await c.req.parseBody<{
    client_id: string;
    redirect_uri: string;
    state?: string;
    code_challenge?: string;
    code_challenge_method?: string;
    email: string;
    password: string;
    region: string;
  }>();

  const { client_id, redirect_uri, state, code_challenge, code_challenge_method, email, password, region } = body;

  // Validate client
  const clientStore = new ClientStore(c.env.OAUTH_CLIENTS);
  const client = await clientStore.get(client_id);
  if (!client || !client.redirect_uris.includes(redirect_uri)) {
    return c.json({ error: 'invalid_client' }, 400);
  }

  // Validate Rohlik credentials by attempting login
  const api = new RohlikAPI({ username: email, password }, { baseUrl: region });
  try {
    await api.login();
    await api.logout();
  } catch {
    return c.html(renderAuthPage({
      client_id,
      redirect_uri,
      state,
      code_challenge,
      code_challenge_method,
      error: 'Invalid Rohlik credentials. Please check your email, password, and region.',
    }), 200);
  }

  // Store encrypted credentials
  const userId = await hashCredentials(email, region);
  const credStore = new CredentialStore(c.env.USER_CREDENTIALS, c.env.ENCRYPTION_KEY);
  await credStore.put(userId, {
    username: email,
    password,
    rohlik_base_url: region,
  });

  // Generate authorization code
  const code = crypto.randomUUID();
  const authCode: OAuthAuthCode = {
    code,
    client_id,
    redirect_uri,
    user_id: userId,
    code_challenge,
    code_challenge_method,
    expires_at: Date.now() + 600_000, // 10 minutes
  };

  const codeStore = new AuthCodeStore(c.env.OAUTH_CODES);
  await codeStore.put(authCode);

  // Redirect back to client
  const redirectUrl = new URL(redirect_uri);
  redirectUrl.searchParams.set('code', code);
  if (state) {
    redirectUrl.searchParams.set('state', state);
  }

  return c.redirect(redirectUrl.toString(), 302);
});

// ─── Token Endpoint ─────────────────────────────────────────────────────────

auth.post('/token', async (c) => {
  const body = await c.req.parseBody<{
    grant_type: string;
    code?: string;
    redirect_uri?: string;
    client_id?: string;
    client_secret?: string;
    code_verifier?: string;
    refresh_token?: string;
  }>();

  const { grant_type, client_id, client_secret } = body;

  // Validate client
  if (!client_id) {
    return c.json({ error: 'invalid_request', error_description: 'client_id is required' }, 400);
  }

  const clientStore = new ClientStore(c.env.OAUTH_CLIENTS);
  const client = await clientStore.get(client_id);
  if (!client || client.client_secret !== client_secret) {
    return c.json({ error: 'invalid_client' }, 401);
  }

  if (grant_type === 'authorization_code') {
    return handleAuthCodeGrant(c, body, client);
  } else if (grant_type === 'refresh_token') {
    return handleRefreshGrant(c, body, client);
  }

  return c.json({ error: 'unsupported_grant_type' }, 400);
});

async function handleAuthCodeGrant(
  c: any,
  body: { code?: string; redirect_uri?: string; code_verifier?: string; client_id?: string },
  client: OAuthClient,
) {
  const { code, redirect_uri, code_verifier } = body;

  if (!code || !redirect_uri) {
    return c.json({ error: 'invalid_request', error_description: 'code and redirect_uri are required' }, 400);
  }

  const codeStore = new AuthCodeStore(c.env.OAUTH_CODES);
  const authCode = await codeStore.get(code);

  if (!authCode || authCode.client_id !== client.client_id || authCode.redirect_uri !== redirect_uri) {
    return c.json({ error: 'invalid_grant' }, 400);
  }

  // PKCE verification
  if (authCode.code_challenge) {
    if (!code_verifier) {
      return c.json({ error: 'invalid_request', error_description: 'code_verifier required' }, 400);
    }
    const expectedChallenge = await computeS256Challenge(code_verifier);
    if (expectedChallenge !== authCode.code_challenge) {
      return c.json({ error: 'invalid_grant', error_description: 'PKCE verification failed' }, 400);
    }
  }

  // Consume the code (single use)
  await codeStore.delete(code);

  // Issue tokens
  const accessToken = crypto.randomUUID();
  const refreshToken = crypto.randomUUID();
  const expiresIn = 3600; // 1 hour

  const token: OAuthToken = {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: 'bearer',
    expires_at: Date.now() + expiresIn * 1000,
    client_id: client.client_id,
    user_id: authCode.user_id,
  };

  const tokenStore = new TokenStore(c.env.OAUTH_TOKENS);
  await tokenStore.put(token);

  return c.json({
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: 'bearer',
    expires_in: expiresIn,
  });
}

async function handleRefreshGrant(
  c: any,
  body: { refresh_token?: string; client_id?: string },
  client: OAuthClient,
) {
  const { refresh_token } = body;

  if (!refresh_token) {
    return c.json({ error: 'invalid_request', error_description: 'refresh_token is required' }, 400);
  }

  const tokenStore = new TokenStore(c.env.OAUTH_TOKENS);
  const existingToken = await tokenStore.getByRefreshToken(refresh_token);

  if (!existingToken || existingToken.client_id !== client.client_id) {
    return c.json({ error: 'invalid_grant' }, 400);
  }

  // Revoke old tokens
  await tokenStore.deleteByRefreshToken(refresh_token);

  // Issue new tokens
  const accessToken = crypto.randomUUID();
  const newRefreshToken = crypto.randomUUID();
  const expiresIn = 3600;

  const token: OAuthToken = {
    access_token: accessToken,
    refresh_token: newRefreshToken,
    token_type: 'bearer',
    expires_at: Date.now() + expiresIn * 1000,
    client_id: client.client_id,
    user_id: existingToken.user_id,
  };

  await tokenStore.put(token);

  return c.json({
    access_token: accessToken,
    refresh_token: newRefreshToken,
    token_type: 'bearer',
    expires_in: expiresIn,
  });
}

// ─── Token Revocation (RFC 7009) ────────────────────────────────────────────

auth.post('/revoke', async (c) => {
  const body = await c.req.parseBody<{
    token: string;
    token_type_hint?: string;
    client_id?: string;
    client_secret?: string;
  }>();

  const { token, token_type_hint, client_id, client_secret } = body;

  if (!token) {
    return c.json({ error: 'invalid_request' }, 400);
  }

  // Validate client if provided
  if (client_id) {
    const clientStore = new ClientStore(c.env.OAUTH_CLIENTS);
    const client = await clientStore.get(client_id);
    if (!client || client.client_secret !== client_secret) {
      return c.json({ error: 'invalid_client' }, 401);
    }
  }

  const tokenStore = new TokenStore(c.env.OAUTH_TOKENS);

  if (token_type_hint === 'refresh_token') {
    await tokenStore.deleteByRefreshToken(token);
  } else {
    await tokenStore.deleteByAccessToken(token);
  }

  // RFC 7009: always return 200 regardless of whether token existed
  return c.json({});
});

// ─── PKCE Helper ────────────────────────────────────────────────────────────

async function computeS256Challenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(hash));
}

function base64UrlEncode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export { auth };
