# Local MCP server

Lets Claude Desktop look at clients and run imports against the **local development database**, using the same code as
the Import page and `npm run import`.

## Tools

| Tool | What it does | Writes? |
| --- | --- | --- |
| `list_clients` | Clients of the coach's account: name, status, phase, check-in settings. | No |
| `get_client` | One client, with the counts of their imported history: check-ins, intakes, photos, programs, meal plans, weight measurements. | No |
| `import_dry_run` | Plans an import from a `.zip` in `imports/`. Returns the counts, errors and warnings. | No |
| `import_run` | Runs an import. Needs `coach_confirmed_consent: true`, and the same zip must pass a dry run with no errors first. | Yes |
| `import_rollback` | Removes one batch: the rows it created and its photos. | Yes |

Rules the server keeps:

- **Local only.** It refuses any database that is not on `localhost`, `127.0.0.1` or `[::1]`. A remote database needs
  `MCP_ALLOW_REMOTE=1` in the server's own config. A tool call cannot set it.
- **Owner only** for imports and rollbacks, as on the Import page.
- **Zips only from `imports/`.** A path outside that folder, a symbolic link pointing out of it, and any file that is not
  a `.zip` are refused.
- **Consent in the chat.** `import_run` writes only when `coach_confirmed_consent` is `true`. The apply step records when
  the consent was confirmed, as the page does.
- **Nothing is sent.** No tool sends email, creates a join code or invites a client.
- **RLS applies.** The server signs in as the coach, so every read and write runs under that session.

`import_run` takes a zip path rather than a batch id: a batch exists only after the apply step, so there is no id to
pass before it. Rollback takes the batch id that the import report returns.

## Setup

1. Start local Supabase and the app's database: `supabase start` in the project folder.
2. Sign up as the coach on the local app (http://localhost:3001/sign-up). The coach must be the account owner.
3. Put the zip in the `imports/` folder in the project root. Use a name, not a path, when you ask for it.
4. Find the Node path. The server needs Node 23.6 or newer:

   ```bash
   which node
   node --version
   ```

5. Add the server to Claude Desktop's config file, `~/Library/Application Support/Claude/claude_desktop_config.json`.
   Replace each placeholder with your own value, and do not commit this file:

   ```json
   {
     "mcpServers": {
       "coaching-platform": {
         "command": "/absolute/path/to/node",
         "args": ["/absolute/path/to/coaching-platform/app/mcp/server.mjs"],
         "env": {
           "NEXT_PUBLIC_SUPABASE_URL": "http://127.0.0.1:54321",
           "NEXT_PUBLIC_SUPABASE_ANON_KEY": "copy from app/.env.development.local",
           "MCP_COACH_EMAIL": "the owner's email",
           "MCP_COACH_PASSWORD": "the owner's local password"
         }
       }
     }
   }
   ```

6. Quit and reopen Claude Desktop. The five tools appear under the server's name.

The config holds the coach's password in plain text, on your machine only. Keep the file out of git. The anon key is the
public key, but keep it out of git too.

## Checks

Run the tests from the `app` folder. They use PGlite and a child process, so they need no running database:

```bash
npm test -- tests/mcp
```

To see the protocol by hand, pipe messages into the server with no config. Each reply should be one JSON line, and each
tool call should say the config is missing:

```bash
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node mcp/server.mjs
```

## Files

- `server.mjs`: the entry point. Reads the config from the environment and speaks the protocol over stdio.
- `protocol.ts`: the JSON-RPC messages: `initialize`, `ping`, `tools/list`, `tools/call`. Written by hand, with no new dependency.
- `tools.ts`: the five tools, and the rules above.
- `session.ts`: the coach's sign-in, the local-only rule and the import command line.
- `reads.ts`: the read-only queries for `list_clients` and `get_client`.
- `guards.ts`: the zip-location rule.
