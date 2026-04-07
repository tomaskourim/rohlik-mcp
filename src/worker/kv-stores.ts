import { encrypt, decrypt } from './crypto.js';
import type { Env, OAuthClient, OAuthToken, OAuthAuthCode, StoredCredentials } from './types.js';

// TTLs in seconds
const AUTH_CODE_TTL = 600;       // 10 minutes
const ACCESS_TOKEN_TTL = 3600;   // 1 hour
const REFRESH_TOKEN_TTL = 2592000; // 30 days

export class ClientStore {
  constructor(private kv: KVNamespace) {}

  async get(clientId: string): Promise<OAuthClient | null> {
    return this.kv.get<OAuthClient>(`client:${clientId}`, 'json');
  }

  async put(client: OAuthClient): Promise<void> {
    await this.kv.put(`client:${client.client_id}`, JSON.stringify(client));
  }

  async delete(clientId: string): Promise<void> {
    await this.kv.delete(`client:${clientId}`);
  }
}

export class TokenStore {
  constructor(private kv: KVNamespace) {}

  async getByAccessToken(token: string): Promise<OAuthToken | null> {
    const data = await this.kv.get<OAuthToken>(`access:${token}`, 'json');
    if (data && data.expires_at < Date.now()) {
      await this.kv.delete(`access:${token}`);
      return null;
    }
    return data;
  }

  async getByRefreshToken(token: string): Promise<OAuthToken | null> {
    const accessToken = await this.kv.get(`refresh:${token}`, 'text');
    if (!accessToken) return null;
    return this.getByAccessToken(accessToken);
  }

  async put(token: OAuthToken): Promise<void> {
    await this.kv.put(
      `access:${token.access_token}`,
      JSON.stringify(token),
      { expirationTtl: ACCESS_TOKEN_TTL }
    );
    if (token.refresh_token) {
      await this.kv.put(
        `refresh:${token.refresh_token}`,
        token.access_token,
        { expirationTtl: REFRESH_TOKEN_TTL }
      );
    }
  }

  async deleteByAccessToken(token: string): Promise<void> {
    const data = await this.kv.get<OAuthToken>(`access:${token}`, 'json');
    if (data?.refresh_token) {
      await this.kv.delete(`refresh:${data.refresh_token}`);
    }
    await this.kv.delete(`access:${token}`);
  }

  async deleteByRefreshToken(token: string): Promise<void> {
    const accessToken = await this.kv.get(`refresh:${token}`, 'text');
    if (accessToken) {
      await this.kv.delete(`access:${accessToken}`);
    }
    await this.kv.delete(`refresh:${token}`);
  }
}

export class AuthCodeStore {
  constructor(private kv: KVNamespace) {}

  async get(code: string): Promise<OAuthAuthCode | null> {
    const data = await this.kv.get<OAuthAuthCode>(`code:${code}`, 'json');
    if (data && data.expires_at < Date.now()) {
      await this.kv.delete(`code:${code}`);
      return null;
    }
    return data;
  }

  async put(authCode: OAuthAuthCode): Promise<void> {
    await this.kv.put(
      `code:${authCode.code}`,
      JSON.stringify(authCode),
      { expirationTtl: AUTH_CODE_TTL }
    );
  }

  async delete(code: string): Promise<void> {
    await this.kv.delete(`code:${code}`);
  }
}

export class CredentialStore {
  constructor(
    private kv: KVNamespace,
    private encryptionKey: string
  ) {}

  async get(userId: string): Promise<StoredCredentials | null> {
    const encrypted = await this.kv.get<StoredCredentials>(`cred:${userId}`, 'json');
    if (!encrypted) return null;

    return {
      username: await decrypt(encrypted.username, this.encryptionKey),
      password: await decrypt(encrypted.password, this.encryptionKey),
      rohlik_base_url: encrypted.rohlik_base_url,
    };
  }

  async put(userId: string, creds: StoredCredentials): Promise<void> {
    const encrypted: StoredCredentials = {
      username: await encrypt(creds.username, this.encryptionKey),
      password: await encrypt(creds.password, this.encryptionKey),
      rohlik_base_url: creds.rohlik_base_url,
    };
    await this.kv.put(`cred:${userId}`, JSON.stringify(encrypted));
  }

  async delete(userId: string): Promise<void> {
    await this.kv.delete(`cred:${userId}`);
  }
}

/** Generate a consistent user ID from credentials */
export async function hashCredentials(username: string, rohlikBaseUrl: string): Promise<string> {
  const data = new TextEncoder().encode(`${username}:${rohlikBaseUrl}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}
