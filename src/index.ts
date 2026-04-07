#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { RohlikAPI } from "./rohlik-api.js";
import { setBaseUrl } from "./locale.js";
import { createMcpServerWithTools } from "./server.js";

// Configure base URL from environment
const envBaseUrl = process.env.ROHLIK_BASE_URL;
if (envBaseUrl) {
  setBaseUrl(envBaseUrl);
}

const debug = process.env.ROHLIK_DEBUG === 'true';

function getCredentials() {
  const username = process.env.ROHLIK_USERNAME;
  const password = process.env.ROHLIK_PASSWORD;

  if (!username || !password) {
    throw new Error('ROHLIK_USERNAME and ROHLIK_PASSWORD environment variables are required');
  }

  return { username, password };
}

function createRohlikAPI() {
  const credentials = getCredentials();
  return new RohlikAPI(credentials, { debug });
}

const server = createMcpServerWithTools(createRohlikAPI);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Rohlik MCP server running on stdio");
}

main().catch((error) => {
  console.error("Server error:", error);
  process.exit(1);
});
