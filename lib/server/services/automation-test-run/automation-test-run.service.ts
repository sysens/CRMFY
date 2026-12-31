import { validateActionConfig } from "@/lib/server/automations"
import { buildDealContext } from "@/lib/server/automations/deal-context"
import { getActiveHttpsmsAccount, resolveAutomationRecipients } from "@/lib/server/automations/employee-alerts"
import { NotFoundError } from "@/lib/server/errors"
import { automationRuleService } from "@/lib/server/services/automation-rule"
import { getActiveWorkspaceEmailAccount } from "@/lib/server/workspace-email"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { ActionType } from "@/lib/types/automation"
import type { Provider } from "@prisma/client"
import type { JsonValue as PrismaJsonValue } from "@prisma/client/runtime/client"
import * as repository from "./automation-test-run.repository"
import type { AutomationDryRunInput, AutomationRunListFilters } from "./automation-test-run.types"

const TRIGGER_STAGE_MOVE_ACTION = "trigger_stage_move"

/** Qabul qiluvchisi bitimga qarab topiladi: namuna bitim bo'lmasa tekshirib bo'lmaydi */
const DEAL_RECIPIENT_TYPES: ReadonlySet<string> = new Set(["responsible", "responsible_manager", "original_lead_operator"])

type SampleDeal = Awaited<ReturnType<typeof repository.findSampleDeal>>
type ActionConfig = NonNullable<ReturnType<typeof validateActionConfig>["data"]>

/** Robot hozir ishga tushsa, amal nega bajarilmay qolishi. Faqat o'qiydi. */
async function findBlocker(
  workspaceId: string,
  actionType: string,
  config: ActionConfig,
  deal: SampleDeal
): Promise<string | null> {
  switch (actionType) {
    case "send_sms":
    case "send_employee_sms":
      if (!(await getActiveHttpsmsAccount(workspaceId))) return "SMS provayder ulanmagan"
      break
    case "send_email":
    case "send_employee_email":
      if (!(await getActiveWorkspaceEmailAccount(workspaceId))) return "Email (SMTP) ulanmagan"
      break
    case "send_whatsapp_message":
      if (!(await repository.hasConnectedChannel(workspaceId, ["whatsapp"]))) return "WhatsApp ulanmagan"
      break
    case "send_message": {
      const provider = "provider" in config ? config.provider : undefined
      const providers = [provider ?? ["telegram", "whatsapp", "instagram", "facebook", "tiktok"]].flat() as Provider[]
      if (!(await repository.hasConnectedChannel(workspaceId, providers))) return "Xabar kanali ulanmagan"
      break
    }
  }

  if (!("recipientType" in config)) return null
  const recipientId = "recipientId" in config ? config.recipientId : undefined
  if (!recipientId && !deal && DEAL_RECIPIENT_TYPES.has(config.recipientType)) return null
  const recipients = await resolveAutomationRecipients(
    workspaceId,
    deal && buildDealContext(deal),
    recipientId ? { ...config, recipientType: "specific_users", recipientUserIds: [recipientId] } : config
  )
  if (recipients.length > 0) return null
  return deal && !recipientId && DEAL_RECIPIENT_TYPES.has(config.recipientType)
    ? `Qabul qiluvchi topilmadi («${deal.title}» bitimi misolida)`
    : "Qabul qiluvchi topilmadi"
}

function toJsonObject(value: JsonObject): JsonObject {
  return value
}

function toSharedJsonValue(value: PrismaJsonValue): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => toSharedJsonValue(item))
  }

  const converted: JsonObject = {}
  for (const [key, nested] of Object.entries(value)) {
    converted[key] = nested === undefined ? null : toSharedJsonValue(nested)
  }
  return converted
}

function summarizeAction(actionType: string): string {
  switch (actionType) {
    case "create_task":
      return "Vazifa yaratilardi"
    case "add_tag":
      return "Bitimga teg qo‘shilardi"
    case "remove_tag":
      return "Bitimdan teg olib tashlanardi"
    case "complete_task":
      return "Vazifa yakunlanardi"
    case "send_ad_event":
      return "Reklama kabinetiga hodisa yuborilardi"
    case "send_telegram_to_employee":
      return "Xodimga Telegram xabari yuborilardi"
    case "validate_application_documents":
      return "Ariza hujjatlari to‘liqligi tekshirilardi"
    case "complete_deal_tasks":
      return "Bitimga bog‘langan ochiq vazifalar yakunlanardi"
    case "schedule_activity":
      return "Qo‘ng‘iroq, uchrashuv yoki xabar faoliyati rejalashtirilardi"
    case "assign_user":
      return "Mas’ul xodim o‘zgartirilardi"
    case "assign_round_robin_online":
      return "Liniyadagi xodimlardan biri navbat bilan tanlanardi"
    case "change_field":
      return "Bitim maydoni o‘zgartirilardi"
    case "send_sms":
      return "SMS yuborilardi"
    case "send_email":
      return "Email yuborilardi"
    case "send_notification":
      return "Xodimga bildirishnoma yuborilardi"
    case "send_message":
      return "Chat kanaliga xabar navbatga qo‘yilardi"
    case "send_whatsapp_message":
      return "WhatsApp xabari navbatga qo‘yilardi"
    case "make_call":
      return "Qo‘ng‘iroq vazifasi yaratilardi"
    case "send_webhook":
      return "Webhook navbatga qo‘yilardi"
    case "wait_delay":
      return "Robot keyingi amallarni kechiktirib davom ettirardi"
    case "add_timeline_comment":
      return "Tarixga izoh qo‘shilardi"
    case "create_feed_post":
      return "Ichki e’lon va xodimlarga bildirishnoma yaratilardi"
    case "create_internal_chat":
      return "Bitimga bog‘langan ichki guruh chat yaratilardi"
    case "add_internal_chat_members":
      return "Ichki guruh chatga xodimlar qo‘shilardi"
    case "send_internal_chat_message":
      return "Ichki guruh chatga xabar yuborilardi"
    case "send_direct_employee_message":
      return "Xodimga ichki xabar yuborilardi"
    case "send_employee_email":
      return "Xodimga kompaniya SMTP serveri orqali email yuborilardi"
    case "send_employee_sms":
      return "Xodimga kompaniya SMS akkaunti orqali SMS yuborilardi"
    case "send_document_for_signature":
      return "Hujjat yaratilardi va imzolash havolasi mijozga yuborilardi"
    case "create_document":
      return "Shablondan CRM hujjati yaratilardi"
    case "update_entity_details":
      return "Kontakt yoki bitim tafsilotlari yangilanardi"
    case "get_entity_details_values":
      return "Kontakt yoki bitim tafsilot qiymatlari olinib tarixga yozilardi"
    case "create_payment_link":
      return "Mijoz uchun to‘lov havolasi yaratilardi"
    case "process_auto_payment":
      return "Avtomatik to‘lov urinishi bajarilardi"
    case "get_payment_information":
      return "To‘lov holati va tafsilotlari olinib tarixga yozilardi"
    case "create_payment_resource":
      return "Bitim ma’lumotlaridan hisob, buyurtma yoki smeta yaratilardi"
    case "get_product_item_information":
      return "Mahsulot/xizmat ma’lumotlari olinib tarixga yozilardi"
    case "create_repeat_lead":
      return "Qaytgan mijoz uchun takroriy lid yaratilardi"
    case "copy_deal":
      return "Bitim sozlamaga ko‘ra nusxalanardi"
    case "update_crm_item":
      return "CRM element maydonlari yangilanardi"
    case "change_observers":
      return "Bitim kuzatuvchilari o‘zgartirilardi"
    case "change_responsible_person":
      return "Bitim mas’ul xodimi almashtirilardi"
    case "change_stage":
      return "Bitim boshqa bosqichga ko‘chirilardi"
    case "change_pipeline":
      return "Bitim boshqa voronkaga ko‘chirilardi"
    case "delete_crm_item":
      return "Bitim savatga o‘tkazilardi"
    case "update_contact":
      return "Kontakt ma’lumotlari yangilanardi"
    case "update_company":
      return "Kompaniya rekvizitlari CRM tafsilotlariga yozilardi"
    case "add_customer_to_exceptions":
      return "Mijoz takroriy sotuv istisnolariga qo‘shilardi"
    case "add_product_item":
      return "Bitim mahsulot/xizmat qatori qo‘shilardi"
    case "copy_or_move_product_items":
      return "Mahsulot qatorlari boshqa bitimga nusxalanardi yoki ko‘chirilardi"
    case "delete_product_items":
      return "Bitim mahsulot qatorlari tozalanardi"
    case "get_task_information":
      return "Vazifa ma’lumotlari olinib keyingi robotlar uchun saqlanardi"
    case "create_list_item":
      return "Ichki ro‘yxatga yangi element qo‘shilardi"
    case "update_list_item":
      return "Ichki ro‘yxat elementi yangilanardi"
    case "get_list_item_information":
      return "Ro‘yxat elementi ma’lumotlari olinardi"
    case "calculate_math_operation":
      return "Matematik amal bajarilib natija o‘zgaruvchiga yozilardi"
    case "update_variable":
      return "Robot o‘zgaruvchisi yangilanardi"
    case "create_spa_item":
      return "Ichki element yaratilardi"
    case "update_spa_item":
      return "Ichki element yangilanardi"
    case "get_spa_item_information":
      return "Ichki element ma’lumotlari olinardi"
    case "delete_spa_item":
      return "Ichki element o‘chirilardi"
    case "create_qr_code":
      return "Bitim uchun QR kod yaratilardi"
    case "create_crm_item":
      return "Yangi lid yoki bitim yaratilardi"
    case "get_crm_item_information":
      return "CRM elementi ma’lumotlari olinardi"
    case "delete_generic_crm_item":
      return "CRM elementi savatga o‘tkazilardi"
    case "get_employee_information":
      return "Xodim ma’lumotlari olinardi"
    case "reserve_resource":
      return "Resurs band qilinardi"
    case "cancel_reservation":
      return "Resurs bandligi bekor qilinardi"
    case "generate_code":
      return "Tasodifiy kod yaratilardi"
    default:
      return "Amal bajarilardi"
  }
}

export class AutomationTestRunService {
  list(filters: AutomationRunListFilters) {
    return repository.listAutomationRuns(filters)
  }

  getById(workspaceId: string, id: string) {
    return repository.findAutomationRunById(workspaceId, id)
  }

  async createDryRun(input: AutomationDryRunInput) {
    const rule = await automationRuleService.getById(input.workspaceId, input.ruleId)
    if (!rule) {
      throw new NotFoundError("Automation rule")
    }

    if (rule.kind === "trigger") {
      const step = {
        ruleId: rule.id,
        actionId: null,
        actionType: TRIGGER_STAGE_MOVE_ACTION,
        status: "completed",
        order: 0,
        inputJson: {
          triggerType: rule.triggerType,
          stageId: rule.stageId ?? null,
        },
        outputJson: toJsonObject({
          dryRun: true,
          summary: "Trigger bitimni shu bosqichga o‘tkazardi",
        }),
      }

      return repository.createAutomationDryRun(input, [step], "completed", {
        dryRun: true,
        steps: 1,
        externalDeliverySkipped: true,
      })
    }

    const sampleDeal = await repository.findSampleDeal(input.workspaceId, {
      ...(input.entityType === "deal" && input.entityId ? { id: input.entityId } : {}),
      stageId: rule.stageId,
      pipelineId: rule.pipelineId,
    })
    const steps = await Promise.all(rule.actions.map(async (action, index) => {
      const configJson = toSharedJsonValue(action.configJson)
      const parsed = validateActionConfig(action.type as ActionType, configJson)
      const blocker = parsed.success ? await findBlocker(input.workspaceId, action.type, parsed.data, sampleDeal) : null
      const status = !parsed.success ? "invalid" : blocker ? "skipped" : "completed"
      return {
        ruleId: rule.id,
        actionId: action.id,
        actionType: action.type,
        status,
        order: action.order ?? index,
        inputJson: {
          configJson,
        },
        outputJson: {
          dryRun: true,
          externalDeliverySkipped: [
            "send_sms",
            "send_email",
            "send_webhook",
            "send_message",
            "send_whatsapp_message",
            "send_employee_email",
            "send_employee_sms",
            "send_document_for_signature",
            "process_auto_payment",
          ].includes(action.type),
          summary: summarizeAction(action.type),
        },
        error: parsed.success ? blocker : `Sozlamasi noto‘g‘ri: ${parsed.error.issues.map((issue) => issue.path.join(".")).join(", ")}`,
      }
    }))

    const hasInvalidStep = steps.some((step) => step.status === "invalid")
    const hasSkippedStep = steps.some((step) => step.status === "skipped")

    return repository.createAutomationDryRun(
      input,
      steps,
      hasInvalidStep ? "failed" : hasSkippedStep ? "skipped" : "completed",
      {
        dryRun: true,
        steps: steps.length,
        externalDeliverySkipped: true,
      },
      hasInvalidStep ? "Ayrim amallarning sozlamasi noto‘g‘ri" : null
    )
  }
}

export const automationTestRunService = new AutomationTestRunService()
