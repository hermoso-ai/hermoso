# The hermoso stdio MCP server (packages/cli, the npm package `hermoso`), the image MCP directories build from this
# repository's root. To self-host the open-source platform, use docker compose (apps/server/Dockerfile).
FROM node:20-alpine
WORKDIR /app
COPY packages/cli/package.json ./
RUN npm install --omit=dev
COPY packages/cli/ ./
# Starts without HERMOSO_TOKEN (introspection works; tool calls need the token)
ENTRYPOINT ["node", "mcp/hermoso-mcp.mjs"]
