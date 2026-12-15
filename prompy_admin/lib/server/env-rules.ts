/**
 * Rules for the admin website's environment (issue 40). Pure, so tests can run
 * them against any set of variables. `checkEnv` returns problems as plain
 * text that names variables, never their values.
 *
 * The important rule: a deployment may only talk to the database it is meant
 * for. Production uses ADMIN_DB_ENVIRONMENT=production; previews and local
 * runs use "test" (a Neon test branch). A mismatch stops the site.
 */

export type DbEnvironment = "production" | "test";

export type EnvSource = Readonly<Record<string, string | undefined>>;

export type EnvCheck = { ok: true; dbEnvironment: DbEnvironment } | { ok: false; problems: string[] };

const SECRET_WORDS = /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|API_?KEY|DATABASE|DB_?URL|CREDENTIAL/i;

const clean = (value: string | undefined) => value?.trim() || undefined;

export function checkEnv(source: EnvSource): EnvCheck {
  const problems: string[] = [];

  // Anything starting NEXT_PUBLIC_ is shipped to every browser.
  for (const name of Object.keys(source)) {
    if (name.startsWith("NEXT_PUBLIC_") && SECRET_WORDS.test(name)) {
      problems.push(`${name} looks like a secret but is public (NEXT_PUBLIC_ is sent to browsers).`);
    }
  }

  const declared = clean(source.ADMIN_DB_ENVIRONMENT);
  if (declared !== undefined && declared !== "production" && declared !== "test") {
    problems.push('ADMIN_DB_ENVIRONMENT must be "production" or "test".');
  }

  const vercelEnv = clean(source.VERCEL_ENV); // production | preview | development
  const nodeEnv = clean(source.NODE_ENV);
  let expected: DbEnvironment | undefined;
  if (vercelEnv === "production") expected = "production";
  else if (vercelEnv === "preview" || vercelEnv === "development") expected = "test";
  else if (nodeEnv !== "production") expected = "test"; // local development and tests

  if (expected) {
    // Local development may leave the variable unset (it means "test").
    const effective = declared ?? (nodeEnv !== "production" && !vercelEnv ? "test" : undefined);
    if (effective === undefined) {
      problems.push(`ADMIN_DB_ENVIRONMENT is not set (this deployment needs "${expected}").`);
    } else if (effective !== expected && (effective === "production" || effective === "test")) {
      problems.push(
        `ADMIN_DB_ENVIRONMENT is "${effective}" but this deployment may only use "${expected}".`,
      );
    }
  } else if (declared === undefined) {
    problems.push("ADMIN_DB_ENVIRONMENT is not set.");
  }

  if (problems.length) return { ok: false, problems };
  return { ok: true, dbEnvironment: (declared ?? "test") as DbEnvironment };
}
