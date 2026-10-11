import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Prisma ORM 7 reads the datasource URL and the seed command from here.
 * `package.json#prisma` is no longer read. DATABASE_URL is optional at
 * generate time so the image build can run `prisma generate` without a database.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: 'ts-node --compiler-options {"module":"CommonJS"} prisma/seed.ts',
  },
  ...(process.env.DATABASE_URL
    ? {
        datasource: {
          url: process.env.DATABASE_URL,
        },
      }
    : {}),
});
