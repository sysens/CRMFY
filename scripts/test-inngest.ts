import { inngest } from "../lib/server/inngest"

async function testInngestFunction() {
  try {
    // Test send-email function
    const result = await inngest.send({
      name: "crm/email.send",
      data: {
        to: "test@example.com",
        subject: "Test Email from Inngest",
        html: "<h1>Hello from Inngest!</h1><p>This is a test email.</p>",
      },
    })

    console.log("Event sent successfully:", result)
  } catch (error) {
    console.error("Error sending event:", error)
  }
}

testInngestFunction()
