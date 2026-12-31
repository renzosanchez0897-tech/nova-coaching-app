# Environments

The app runs against one of two Supabase projects. The file that sets which one is decided by how the app starts.

| Environment | How it starts | Supabase it reads | Settings come from |
| --- | --- | --- | --- |
| Local development | `npm run dev` in `app/` | The local copy in Docker (`http://127.0.0.1:54321`) | `app/.env.development.local` |
| Hosted | A production build, on the hosting platform | The hosted project | The hosting platform's environment settings |

Rules:

- `app/.env.local` holds no Supabase settings. Next.js reads it in every mode, so a hosted URL there would reach a production build on this machine. The file stays empty of Supabase values on purpose.
- Only the project URL and the anon key are used. The service role key never goes into any env file.
- The local values come from `supabase status`. The hosted values come from the Supabase project's API settings, and you set them on the hosting platform when the app goes online.
- `app/.env.example` is the committed template. Copy it to `app/.env.development.local` for local work.

Check which project each mode reads, without starting anything:

```bash
cd app
node -e 'const {loadEnvConfig}=require("@next/env");const d=process.argv[1]==="true";const {combinedEnv,loadedEnvFiles}=loadEnvConfig(process.cwd(),d);console.log(d?"dev":"prod",loadedEnvFiles.map(f=>f.path.split("/").pop()).join(", ")||"(none)",new URL(combinedEnv.NEXT_PUBLIC_SUPABASE_URL||"http://unset.invalid").host)' true
```

Run it once with `true` (dev) and once with `false` (production). Each run is its own process, because the loader caches its first result.
