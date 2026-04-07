import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Env } from './worker/types.js';
import { auth } from './worker/auth-routes.js';
import { TokenStore, CredentialStore } from './worker/kv-stores.js';
import { RohlikAPI } from './rohlik-api.js';
import { setBaseUrl } from './locale.js';
import { createMcpServerWithTools } from './server.js';

const app = new Hono<{ Bindings: Env }>();

// ─── CORS ───────────────────────────────────────────────────────────────────

app.use('*', cors({
  origin: '*',
  allowHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Mcp-Protocol-Version'],
  allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  exposeHeaders: ['Mcp-Session-Id'],
}));

// ─── Health check ───────────────────────────────────────────────────────────

app.get('/health', (c) => c.json({ status: 'ok', service: 'rohlik-mcp' }));

// ─── OAuth routes ───────────────────────────────────────────────────────────

app.route('/', auth);

// ─── MCP endpoint ───────────────────────────────────────────────────────────

app.all('/mcp', async (c) => {
  // Extract Bearer token
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'unauthorized', error_description: 'Bearer token required' }, 401);
  }
  const accessToken = authHeader.slice(7);

  // Verify token
  const tokenStore = new TokenStore(c.env.OAUTH_TOKENS);
  const token = await tokenStore.getByAccessToken(accessToken);
  if (!token) {
    return c.json({ error: 'invalid_token', error_description: 'Token expired or invalid' }, 401);
  }

  // Get user credentials
  const credStore = new CredentialStore(c.env.USER_CREDENTIALS, c.env.ENCRYPTION_KEY);
  const creds = await credStore.get(token.user_id);
  if (!creds) {
    return c.json({ error: 'server_error', error_description: 'User credentials not found' }, 500);
  }

  // Set locale for this request
  setBaseUrl(creds.rohlik_base_url);

  // Create MCP server with tools bound to this user's credentials
  const createRohlikAPI = () => new RohlikAPI(
    { username: creds.username, password: creds.password },
    { baseUrl: creds.rohlik_base_url }
  );
  const server = createMcpServerWithTools(createRohlikAPI);

  // Create stateless transport
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
  });

  await server.connect(transport);

  // Handle the request
  const response = await transport.handleRequest(c.req.raw);
  return response;
});

export default app;
