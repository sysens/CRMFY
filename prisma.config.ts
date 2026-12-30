import "dotenv/config"
import { defineConfig } from "prisma/config"

export default defineConfig({
  schema: "prisma/schema",
  // Prisma's env() helper throws when the variable is missing, and Docker generates the client without a database.
  datasource: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL,
  },
  migrations: {
    path: "prisma/schema/migrations",
  },
})
