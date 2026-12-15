import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "./generated/prisma/client";
import { requireDatabaseUrl } from "./server/env";

// One client per server process, created on first use so importing this
// module never needs a database connection. The connection is the limited
// Postgres role prompy_admin_site (issue 41), never the owner string.
const globalForPrisma = globalThis as unknown as { adminPrisma?: PrismaClient };

function getClient(): PrismaClient {
  if (globalForPrisma.adminPrisma) return globalForPrisma.adminPrisma;
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: requireDatabaseUrl() }) });
  globalForPrisma.adminPrisma = client;
  return client;
}

export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getClient();
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
