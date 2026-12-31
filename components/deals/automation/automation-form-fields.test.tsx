import { useEffect, useState } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@/lib/client/api"
import { AutomationRuleForm } from "./AutomationRuleForm"
import type { AutomationDraft } from "./types"

const stage = { id: "stage-1", name: "Yangi" }
let latest: AutomationDraft

function Harness({ initial }: { initial: Partial<AutomationDraft> }) {
  const [draft, setDraft] = useState<AutomationDraft>({
    stage,
    name: "Robot",
    kind: "rule",
    groupKey: "new",
    triggerType: "stage_entry",
    triggerConfigJson: { stageId: stage.id },
    actionConfigJson: {},
    enabled: true,
    ...initial,
  })
  useEffect(() => {
    latest = draft
  }, [draft])
  return (
    <AutomationRuleForm draft={draft} stage={stage} saving={false} onDraftChange={setDraft} onCancel={vi.fn()} onSave={vi.fn()} />
  )
}

describe("robot formasi maydonlari", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
    vi.spyOn(api, "request").mockResolvedValue({
      pipelines: [{ id: "p-1", name: "Savdo", stages: [stage, { id: "stage-2", name: "Shartnoma" }] }],
    } as never)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  // Haqiqiy Radix Select bilan: AutomationRuleForm.test.tsx uni native select'ga almashtiradi
  it.each([
    ["change_stage", "Maqsad bosqich", "stageId"],
    ["validate_application_documents", "Hujjatlar to‘liq bo‘lsa, o‘tkaziladigan bosqich", "targetStageId"],
  ] as const)("%s: bosqich ID yozib emas, nomidan tanlanadi", async (actionType, label, field) => {
    render(<Harness initial={{ actionType, actionConfigJson: { [field]: "" } }} />)

    fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "ArrowDown" })
    fireEvent.keyDown(await screen.findByRole("option", { name: "Shartnoma" }), { key: "Enter" })

    expect(latest.actionConfigJson[field]).toBe("stage-2")
  })

  it("summalar butun birlikda yoziladi, tiyinda saqlanadi", () => {
    render(
      <Harness
        initial={{ actionType: "create_payment_link", actionConfigJson: { amountCents: 150000, productsText: "Kurs 1=50050\nXizmat={{deal.valueCents}}" } }}
      />
    )
    const amount = screen.getByRole<HTMLInputElement>("textbox", { name: /^Summa/ })
    const products = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Mahsulot/ })
    expect(amount.value).toBe("1500")
    expect(products.value).toBe("Kurs 1=500.5\nXizmat={{deal.valueCents}}")

    fireEvent.change(amount, { target: { value: "2000,5" } })
    fireEvent.change(products, { target: { value: "Kurs 1=1.500.000 so'm\nViza=1 000\nXizmat={{deal.valueCents}}\nBo'sh=" } })

    expect(latest.actionConfigJson).toMatchObject({
      amountCents: 200050,
      productsText: "Kurs 1=150000000 so'm\nViza=100000\nXizmat={{deal.valueCents}}\nBo'sh=",
    })
    expect(amount.value).toBe("2000,5")
    expect(products.value).toBe("Kurs 1=1.500.000 so'm\nViza=1 000\nXizmat={{deal.valueCents}}\nBo'sh=")

    // Noto'g'ri summa: eski qiymat jim saqlanib qolmaydi
    fireEvent.change(amount, { target: { value: "2000,555" } })
    expect(amount.getAttribute("aria-invalid")).toBe("true")
    expect(latest.actionConfigJson.amountCents).toBeNaN()
  })

  it("Sozlamalarda yaratilgan amallar shu oynada ham o'z maydoni bilan ochiladi", async () => {
    const { unmount } = render(<Harness initial={{ actionType: "add_tag", actionConfigJson: { tag: "vip" } }} />)
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Teg" }).value).toBe("vip")
    unmount()

    render(<Harness initial={{ actionType: "change_field", actionConfigJson: { field: "leadSource", value: "Instagram" } }} />)
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Yangi qiymat" }).value).toBe("Instagram")

    // Maydon almashsa, eski maydonning qiymati qolib ketmasin
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Maydon" }), { key: "ArrowDown" })
    fireEvent.keyDown(await screen.findByRole("option", { name: "Bosqich" }), { key: "Enter" })
    expect(latest.actionConfigJson).toEqual({ field: "stageId", value: "" })

    fireEvent.keyDown(screen.getByRole("combobox", { name: "Yangi qiymat" }), { key: "ArrowDown" })
    fireEvent.keyDown(await screen.findByRole("option", { name: "Shartnoma" }), { key: "Enter" })
    expect(latest.actionConfigJson).toEqual({ field: "stageId", value: "stage-2" })
  })

  it("maydon o'zgarishi triggeri maydonni ro'yxatdan oladi va summani tiyinda saqlaydi", async () => {
    render(
      <Harness
        initial={{ kind: "trigger", triggerType: "item_field_changed", triggerConfigJson: { stageId: stage.id, field: "status", to: "won" } }}
      />
    )

    fireEvent.keyDown(screen.getByRole("combobox", { name: "Maydon" }), { key: "ArrowDown" })
    fireEvent.keyDown(await screen.findByRole("option", { name: "Summa" }), { key: "Enter" })
    expect(latest.triggerConfigJson).toMatchObject({ field: "valueCents", from: "", to: "" })

    fireEvent.change(screen.getByRole("textbox", { name: "Yangi qiymat" }), { target: { value: "1500" } })
    expect(latest.triggerConfigJson.to).toBe(150000)
  })
})
