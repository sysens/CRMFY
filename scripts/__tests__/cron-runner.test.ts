import { describe, expect, it } from "vitest"

import { CRON_JOBS, cronMatches, parseCronExpression, resolveJobs } from "../cron-runner.mjs"

describe("cron-runner schedule parsing", () => {
  it("matches every-minute schedules", () => {
    const parsed = parseCronExpression("* * * * *")
    expect(cronMatches(parsed, new Date("2026-10-05T10:17:00Z"))).toBe(true)
  })

  it("matches daily 03:00 only at that minute", () => {
    const parsed = parseCronExpression("0 3 * * *")
    expect(cronMatches(parsed, new Date("2026-10-05T03:00:30Z"))).toBe(true)
    expect(cronMatches(parsed, new Date("2026-10-05T03:01:00Z"))).toBe(false)
    expect(cronMatches(parsed, new Date("2026-10-05T04:00:00Z"))).toBe(false)
  })

  it("matches Monday 08:00 for weekly reports (2026-10-05 is a Monday)", () => {
    const parsed = parseCronExpression("0 8 * * 1")
    expect(cronMatches(parsed, new Date("2026-10-05T08:00:00Z"))).toBe(true)
    expect(cronMatches(parsed, new Date("2026-10-06T08:00:00Z"))).toBe(false)
  })

  it("respects CRON_TIMEZONE", () => {
    const parsed = parseCronExpression("0 8 * * 1")
    // 08:00 Asia/Tashkent (UTC+5) == 03:00 UTC
    expect(cronMatches(parsed, new Date("2026-10-05T03:00:00Z"), "Asia/Tashkent")).toBe(true)
    expect(cronMatches(parsed, new Date("2026-10-05T08:00:00Z"), "Asia/Tashkent")).toBe(false)
  })

  it("supports steps, ranges and lists", () => {
    const parsed = parseCronExpression("*/15 9-17 * * 1,3,5")
    expect(cronMatches(parsed, new Date("2026-10-05T09:45:00Z"))).toBe(true)
    expect(cronMatches(parsed, new Date("2026-10-05T09:50:00Z"))).toBe(false)
    expect(cronMatches(parsed, new Date("2026-10-06T09:45:00Z"))).toBe(false)
  })

  it("rejects invalid expressions", () => {
    expect(() => parseCronExpression("* * * *")).toThrow()
    expect(() => parseCronExpression("61 * * * *")).toThrow()
    expect(() => parseCronExpression("*/0 * * * *")).toThrow()
  })
})

describe("cron-runner job resolution", () => {
  it("keeps destructive cleanup disabled unless explicitly enabled", () => {
    expect(resolveJobs({}).map((job) => job.name)).not.toContain("cleanup")
    expect(resolveJobs({ CRON_ENABLE_CLEANUP: "true" }).map((job) => job.name)).toContain("cleanup")
  })

  it("honours CRON_DISABLED_JOBS and schedule overrides", () => {
    const jobs = resolveJobs({
      CRON_DISABLED_JOBS: "process-queues, task-reminders",
      CRON_SCHEDULE_WEEKLY_REPORTS: "30 6 * * 1",
    })
    const names = jobs.map((job) => job.name)
    expect(names).not.toContain("process-queues")
    expect(names).not.toContain("task-reminders")
    expect(jobs.find((job) => job.name === "weekly-reports")?.schedule).toBe("30 6 * * 1")
  })

  it("runs weekly reports again the same Monday so that failed emails are retried", () => {
    const { schedule } = CRON_JOBS.find((job) => job.name === "weekly-reports")!
    const runs = (time: string) => cronMatches(parseCronExpression(schedule), new Date(time))
    expect(runs("2026-10-05T08:00:00Z")).toBe(true)
    expect(runs("2026-10-05T09:00:00Z")).toBe(true)
    expect(runs("2026-10-06T09:00:00Z")).toBe(false)
  })

  it("only targets /api/cron routes", () => {
    for (const job of CRON_JOBS) {
      expect(job.path.startsWith("/api/cron/")).toBe(true)
    }
  })
})
