#!/usr/bin/env node
// The command-line import. The same plan, apply and rollback code as the Import page.
//
//   npm run import -- <folder-or-zip> --name <batch-name> --coach <coach-email> [--commit --confirm-consent] [--allow ID,ID] [--today YYYY-MM-DD] [--allow-remote]
//   npm run import -- --rollback <batch-id> --coach <coach-email> [--allow-remote]
//
// A run is a dry run unless --commit is given, and --commit also needs --confirm-consent. Each run prints one JSON line.
// npm prints its own header line first; run with --silent (npm run --silent import -- ...) for the JSON alone.
// Exit code 0 when there are no errors, 1 when there are, or when a run is refused.
//
// The connection comes from the environment. No value is written to a file or printed:
//   NEXT_PUBLIC_SUPABASE_URL       the project URL; its host decides whether the target is local
//   NEXT_PUBLIC_SUPABASE_ANON_KEY  the public anon key
//   IMPORT_ACCESS_TOKEN            the signed-in owner's access token, set in the shell for this run only
// Only the account owner can import or roll back.
import { registerHooks } from 'node:module';
import { resolve as resolveTypeScript } from './ts-resolver.mjs';

// Type stripping and registerHooks need a recent Node (23.6 or later).
registerHooks({ resolve: resolveTypeScript });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const token = process.env.IMPORT_ACCESS_TOKEN;

const printLine = (text) => console.log(text);
const fail = (message) => {
  printLine(JSON.stringify({ ok: false, mode: null, target: null, written: false, message }));
  process.exitCode = 1;
};

if (!url || !anonKey || !token) {
  fail('Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and IMPORT_ACCESS_TOKEN in the environment. Nothing was written.');
} else {
  try {
    const { createClient } = await import('@supabase/supabase-js');
    const { runCli } = await import('../src/lib/import/cli.ts');
    const { supabaseImportReader, supabaseRpc } = await import('../src/lib/import/supabase.ts');
    const { CLIENT_MEDIA_BUCKET } = await import('../src/lib/media/storage.ts');
    const { fetchPut, supabaseMediaStorage } = await import('../src/lib/media/supabase.ts');

    const supabase = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const deps = {
      databaseUrl: url,
      viewer: async () => {
        const { data: user, error: userError } = await supabase.auth.getUser(token);
        if (userError || !user.user) return null;
        const { data, error } = await supabase
          .from('memberships')
          .select('account_id, role')
          .eq('user_id', user.user.id)
          .eq('status', 'active')
          .maybeSingle();
        if (error || !data) return null;
        return { email: user.user.email ?? null, accountId: data.account_id, role: data.role };
      },
      reader: (accountId) => supabaseImportReader(supabase, accountId),
      rpc: supabaseRpc(supabase),
      storage: supabaseMediaStorage(supabase, CLIENT_MEDIA_BUCKET),
      put: fetchPut,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    };

    process.exitCode = await runCli(process.argv.slice(2), deps, { line: printLine });
  } catch {
    // The error itself is not printed: it could carry a value from the connection or from a file.
    fail('The import stopped unexpectedly. Nothing else was done.');
  }
}
