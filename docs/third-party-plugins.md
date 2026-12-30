# Third-party plugins in Megan

In Workspace → Intelligence & Create → Plugins, sign in and choose **Third-party & MCP**. Import a 2 MB ZIP, a 150 KB JSON package or an MCP configuration, or choose **Add MCP server**. Import previews names, instructions, exact remote endpoints and unsupported components before installation. Installed packages are encrypted and private to the verified account. Use the Third-party tab of the chat Plugins launcher to review a skill or discover a remote tool, approve that individual operation, then optionally attach the reviewed text result. No external request is made at installation.

## Supported packages

- A portable `plugin.json` or `.codex-plugin/plugin.json` / `.claude-plugin/plugin.json` with text `skills/*/SKILL.md` and `mcp.json` / `.mcp.json`. One top-level package directory is supported.
- An inline JSON manifest, such as:
  ```json
  {
    "name": "Documentation helper",
    "version": "1.0.0",
    "description": "Search public documentation",
    "mcpServers": {
      "docs": {"type": "streamable-http", "url": "https://developers.openai.com/mcp"}
    },
    "skills": [
      {"name": "Review sources", "description": "Review evidence", "instructions": "Use official sources and cite them.", "format": "json"}
    ]
  }
  ```
- Standard `{"mcpServers":{"name":{"url":"https://your-public-service/mcp"}}}` configuration.
- Public HTTPS remote Streamable HTTP with modern 2026-07-28 and legacy 2025-03-26 through 2025-11-25 handshake. Some servers require explicit protocol selection. Anonymous access and supplied scoped bearer tokens work with compatible remote services. OAuth-only service sign-in must be completed through its provider and the resulting token supplied manually; no automatic OAuth authorization or token refresh is implemented. Tokens stay in current panel memory and are not saved.

Executable plugins, local stdio/commands, custom headers, legacy separate SSE endpoints, browser UI components, scripts/hooks and referenced supporting assets do not run. The plugin cannot grant additional permissions or automatically access the user's private files. MCP tool discovery lists up to 40 supported tools from the first page; schema references, custom MCP header annotations and interactive result methods are excluded. Individual tool calls may be read/write or billable depending on the external service. Read-only hints are unverified. No tool execution by model or background agent, no automatic retry. A cancelled connection may already have executed an approved remote action.

## Safety boundaries
Account-scoped encrypted manifests, forced RLS, expected revision compare-and-swap, fixed action-specific endpoints, explicit approval for installation/discovery/call, exact endpoint and refreshed schema fingerprint verification, public IPv4 DNS pinning with original TLS hostname validation, no redirects, 128 KB responses, bounded request duration, 20 requests per account per UTC day. Untrusted output is displayed as plain text and only staged after review. Account or endpoint changes require re-review. Remote provider quotas and fees remain separate; no Megan paid model invocation is added.

Reference formats: [Agent plugin package](https://developers.openai.com/plugins/build/plugins), [Streamable HTTP transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [legacy transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
