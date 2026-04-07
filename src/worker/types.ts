export interface Env {
  // KV Namespaces
  OAUTH_CLIENTS: KVNamespace;
  OAUTH_TOKENS: KVNamespace;
  OAUTH_CODES: KVNamespace;
  USER_CREDENTIALS: KVNamespace;

  // Secrets
  ENCRYPTION_KEY: string;

  // Config vars
  BASE_URL?: string; // Worker's public URL (e.g. https://rohlik-mcp.your-domain.workers.dev)
}

export interface OAuthClient {
  client_id: string;
  client_secret: string;
  redirect_uris: string[];
  client_name?: string;
  created_at: number;
}

export interface OAuthToken {
  access_token: string;
  refresh_token?: string;
  token_type: 'bearer';
  expires_at: number;
  client_id: string;
  user_id: string; // hash of rohlik credentials
  scope?: string;
}

export interface OAuthAuthCode {
  code: string;
  client_id: string;
  redirect_uri: string;
  user_id: string;
  code_challenge?: string;
  code_challenge_method?: string;
  expires_at: number;
}

export interface StoredCredentials {
  username: string;  // encrypted
  password: string;  // encrypted
  rohlik_base_url: string;
}
