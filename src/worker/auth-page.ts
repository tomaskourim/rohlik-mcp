/**
 * HTML page rendered during OAuth authorization flow.
 * User provides their Rohlik credentials and selects their region.
 */

export function renderAuthPage(params: {
  client_id: string;
  redirect_uri: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  error?: string;
}): string {
  const { client_id, redirect_uri, state, code_challenge, code_challenge_method, error } = params;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Rohlik MCP - Sign In</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #f5f5f5;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      padding: 20px;
    }
    .card {
      background: white;
      border-radius: 12px;
      box-shadow: 0 2px 20px rgba(0,0,0,0.1);
      padding: 40px;
      max-width: 420px;
      width: 100%;
    }
    .logo {
      text-align: center;
      margin-bottom: 24px;
      font-size: 28px;
      font-weight: 700;
      color: #2d8f3c;
    }
    .subtitle {
      text-align: center;
      color: #666;
      margin-bottom: 32px;
      font-size: 14px;
    }
    .error {
      background: #fee;
      border: 1px solid #fcc;
      color: #c33;
      padding: 12px;
      border-radius: 8px;
      margin-bottom: 20px;
      font-size: 14px;
    }
    label {
      display: block;
      font-weight: 600;
      margin-bottom: 6px;
      color: #333;
      font-size: 14px;
    }
    input, select {
      width: 100%;
      padding: 12px;
      border: 1px solid #ddd;
      border-radius: 8px;
      font-size: 16px;
      margin-bottom: 20px;
      transition: border-color 0.2s;
    }
    input:focus, select:focus {
      outline: none;
      border-color: #2d8f3c;
      box-shadow: 0 0 0 3px rgba(45,143,60,0.1);
    }
    button {
      width: 100%;
      padding: 14px;
      background: #2d8f3c;
      color: white;
      border: none;
      border-radius: 8px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.2s;
    }
    button:hover { background: #247a32; }
    button:disabled { background: #999; cursor: not-allowed; }
    .info {
      text-align: center;
      margin-top: 20px;
      font-size: 12px;
      color: #999;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">Rohlik MCP</div>
    <div class="subtitle">Sign in with your Rohlik Group account to connect</div>
    ${error ? `<div class="error">${escapeHtml(error)}</div>` : ''}
    <form method="POST" action="/authorize" id="authForm">
      <input type="hidden" name="client_id" value="${escapeHtml(client_id)}">
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirect_uri)}">
      ${state ? `<input type="hidden" name="state" value="${escapeHtml(state)}">` : ''}
      ${code_challenge ? `<input type="hidden" name="code_challenge" value="${escapeHtml(code_challenge)}">` : ''}
      ${code_challenge_method ? `<input type="hidden" name="code_challenge_method" value="${escapeHtml(code_challenge_method)}">` : ''}

      <label for="region">Region</label>
      <select name="region" id="region" required>
        <option value="https://www.rohlik.cz">Rohlik.cz (Czech Republic)</option>
        <option value="https://www.knuspr.de">Knuspr.de (Germany)</option>
        <option value="https://www.gurkerl.at">Gurkerl.at (Austria)</option>
        <option value="https://www.kifli.hu">Kifli.hu (Hungary)</option>
        <option value="https://www.sezamo.ro">Sezamo.ro (Romania)</option>
      </select>

      <label for="email">Email</label>
      <input type="email" name="email" id="email" required placeholder="your-email@example.com" autocomplete="email">

      <label for="password">Password</label>
      <input type="password" name="password" id="password" required placeholder="Your Rohlik password" autocomplete="current-password">

      <button type="submit" id="submitBtn">Sign In & Authorize</button>
    </form>
    <div class="info">
      Your credentials are encrypted and stored securely.<br>
      They are only used to access the Rohlik API on your behalf.
    </div>
  </div>
  <script>
    document.getElementById('authForm').addEventListener('submit', function() {
      var btn = document.getElementById('submitBtn');
      btn.disabled = true;
      btn.textContent = 'Signing in...';
    });
  </script>
</body>
</html>`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
