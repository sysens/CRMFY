"use client"

import * as Sentry from "@sentry/nextjs"

export default function TestSentryPage() {
  const handleClick = () => {
    console.log("Sending test error to Sentry...")
    Sentry.captureException(new Error("Manual test error from button"))
    alert("Error sent! Check Sentry dashboard.")
  }

  return (
    <div style={{ padding: "2rem" }}>
      <h1>Simple Sentry Test</h1>
      <button 
        onClick={handleClick}
        style={{
          padding: "1rem 2rem",
          fontSize: "1.2rem",
          cursor: "pointer",
          backgroundColor: "#7553FF",
          color: "white",
          border: "none",
          borderRadius: "8px"
        }}
      >
        Send Test Error
      </button>
    </div>
  )
}
