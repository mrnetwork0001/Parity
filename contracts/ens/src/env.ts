/**
 * The ens:* scripts read the repo-root .env, where .env.example leaves unused keys blank (`KEY=`).
 * A blank value means "not set", so drop blanks before any script reads process.env: otherwise
 * `env.KEY ?? fallback` keeps the empty string and skips the documented default.
 * Imported first by cli.ts and by the scripts that do not use it.
 */
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined && value.trim() === "") delete process.env[key];
}

export {};
