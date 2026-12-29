import { ensureAdminFixture } from "./lib/create-admin-fixture"

/**
 * Bootstrap super-admin yaratadi/yangilaydi.
 *
 * Talab qilinadi: ADMIN_EMAIL, ADMIN_PASSWORD (productionda kuchli parol siyosati).
 * Mavjud admin paroli faqat ADMIN_RESET_PASSWORD=true bo'lsa qayta yoziladi.
 */
async function main() {
  console.log("Creating/Updating admin user...")

  const result = await ensureAdminFixture()

  console.log("Admin user created/updated successfully!")
  console.log("================================")
  console.log("Email:", result.email)
  console.log(
    "Password:",
    result.passwordUpdated ? "set from ADMIN_PASSWORD" : "unchanged (set ADMIN_RESET_PASSWORD=true to rotate)"
  )
  console.log("Workspace:", result.workspaceName)
  console.log("Workspace ID:", result.workspaceId)
  console.log("================================")
}

main().catch((error: Error) => {
  console.error(error)
  process.exitCode = 1
})
