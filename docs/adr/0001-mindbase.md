# ADR 0001: Mindbase storage and MCP

## Status

Accepted.

## 1. Firebase Functions host the MCP server

The MCP endpoint is the Gen 2 function `mcp` in `europe-west8`. The function uses the official MCP TypeScript SDK on Node.js 22. Hosting rewrites `/mcp` to that function. The public URL is `https://philipps-mind.web.app/mcp`. The consent page is the SPA route `/oauth/consent`. The functions and Hosting deploy together. The rewrites name those functions.

## 2. Streamable HTTP is stateless

The function uses the SDK Streamable HTTP transport. Each request creates a new server. The process stores no user session and no per-user global state. The same handler accepts the legacy `initialize` handshake and the later `server/discover` handshake.

## 3. Firestore is the only database

Sources, knowledge, topics, relationships, and the search index are documents under `users/{uid}`. There is no second database and no external search service. The index is derived. The knowledge document remains the source of truth.

## 4. Search uses a cursor

A query picks the longest token for one `array-contains` read. Other tokens, topics, and types are filtered in memory. The default page is 5 hits. The maximum is 20. One request reads at most 100 index documents. The cursor stores a query fingerprint and the last position. A different query cannot reuse that cursor. This search is lexical. It is not a semantic search.

## 5. Authentication and user isolation

Google sign-in proves the user. The OAuth server then issues an access token for that uid. The token audience is the MCP URL. The issuer is `https://philipps-mind.web.app`. ChatGPT uses the authorization code flow with PKCE. The client authentication method is `none`. A refresh token uses the scope `offline_access`.

The function also accepts a Firebase ID token for the same project. Anonymous tokens are rejected. Security rules let that user read and block client writes. Clients cannot read or write the OAuth request, code, or refresh documents. The function writes only under `users/{uid}` for the verified uid. The Admin SDK does not skip that check.
