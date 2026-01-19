import { sendEmail, type SendEmailInput } from "./email"

export async function sendMail({ to, subject, html }: { to: string; subject: string; html: string }) {
  return sendEmail({ to, subject, html })
}
