import { validateActionConfig } from "@/lib/server/automations"
import { NotFoundError } from "@/lib/server/errors"
import { automationRuleService } from "@/lib/server/services/automation-rule"
import type { JsonObject, JsonValue } from "@/lib/shared/json"
import type { ActionType } from "@/lib/types/automation"
import type { JsonValue as PrismaJsonValue } from "@prisma/client/runtime/client"
import * as repository from "./automation-test-run.repository"
import type { AutomationDryRunInput, AutomationRunListFilters } from "./automation-test-run.types"

const TRIGGER_STAGE_MOVE_ACTION = "trigger_stage_move"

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
      return "Online xodimlardan biri round-robin orqali tanlanardi"
    case "change_field":
      return "Bitim maydoni o‘zgartirilardi"
    case "send_sms":
      return "SMS yuborilardi"
    case "send_email":
      return "Email yuborilardi"
    case "send_notification":
      return "Xodimga notification yuborilardi"
    case "send_message":
      return "Chat kanaliga xabar navbatga qo‘yilardi"
    case "send_whatsapp_message":
      return "WhatsApp xabari navbatga qo‘yilardi"
    case "make_call":
      return "Qo‘ng‘iroq vazifasi yaratilardi"
    case "send_webhook":
      return "Webhook navbatga qo‘yilardi"
    case "wait_delay":
      return "Robot keyingi actionlarni kechiktirib davom ettirardi"
    case "add_timeline_comment":
      return "Timeline izohi qo‘shilardi"
    case "create_feed_post":
      return "Ichki feed post va xodim notificationlari yaratilardi"
    case "create_internal_chat":
      return "Bitimga bog‘langan ichki guruh chat yaratilardi"
    case "add_internal_chat_members":
      return "Ichki guruh chatga xodimlar qo‘shilardi"
    case "send_internal_chat_message":
      return "Ichki guruh chatga xabar yuborilardi"
    case "send_direct_employee_message":
      return "Xodimga ichki direct xabar yuborilardi"
    case "send_employee_email":
      return "Xodimga workspace SMTP orqali email yuborilardi"
    case "send_employee_sms":
      return "Xodimga workspace SMS akkaunti orqali SMS yuborilardi"
    case "send_document_for_signature":
      return "Hujjat yaratilardi va imzolash havolasi mijozga yuborilardi"
    case "create_document":
      return "Shablondan CRM hujjati yaratilardi"
    case "update_entity_details":
      return "Kontakt yoki bitim tafsilotlari yangilanardi"
    case "get_entity_details_values":
      return "Kontakt yoki bitim tafsilot qiymatlari olinib timeline’ga yozilardi"
    case "create_payment_link":
      return "Mijoz uchun to‘lov havolasi yaratilardi"
    case "process_auto_payment":
      return "Avtomatik to‘lov urinishi xavfsiz audit bilan bajarilardi"
    case "get_payment_information":
      return "To‘lov statusi va tafsilotlari olinib timeline’ga yozilardi"
    case "create_payment_resource":
      return "Bitim ma’lumotlaridan invoice/order/estimate source item yaratilardi"
    case "get_product_item_information":
      return "Mahsulot/xizmat ma’lumotlari olinib timeline’ga yozilardi"
    case "create_repeat_lead":
      return "Qaytgan mijoz uchun takroriy lid yaratilardi"
    case "copy_deal":
      return "Bitim konfiguratsiyaga ko‘ra nusxalanardi"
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
      return "Bitim soft-delete qilinardi"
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
      return "Automation o‘zgaruvchisi yangilanardi"
    case "create_spa_item":
      return "Smart-process elementi yaratilardi"
    case "update_spa_item":
      return "Smart-process elementi yangilanardi"
    case "get_spa_item_information":
      return "Smart-process elementi ma’lumotlari olinardi"
    case "delete_spa_item":
      return "Smart-process elementi soft-delete qilinardi"
    case "create_qr_code":
      return "CRM item uchun QR kod metadata’si yaratilardi"
    case "create_crm_item":
      return "Yangi lead yoki bitim yaratilardi"
    case "get_crm_item_information":
      return "CRM elementi ma’lumotlari olinardi"
    case "delete_generic_crm_item":
      return "CRM elementi soft-delete qilinardi"
    case "get_employee_information":
      return "Xodim ma’lumotlari olinardi"
    case "reserve_resource":
      return "Resurs band qilinardi"
    case "cancel_reservation":
      return "Resurs bandligi bekor qilinardi"
    case "generate_code":
      return "Random kod yaratilardi"
    default:
      return "Action bajarilardi"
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
          summary: "Trigger CRM item’ni shu bosqichga o‘tkazardi",
        }),
      }

      return repository.createAutomationDryRun(input, [step], "completed", {
        dryRun: true,
        steps: 1,
        externalDeliverySkipped: true,
      })
    }

    const steps = rule.actions.map((action, index) => {
      const configJson = toSharedJsonValue(action.configJson)
      const parsed = validateActionConfig(action.type as ActionType, configJson)
      const status = parsed.success ? "completed" : "invalid"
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
        error: parsed.success ? null : `Sozlamasi noto‘g‘ri: ${parsed.error.issues.map((issue) => issue.path.join(".")).join(", ")}`,
      }
    })

    const hasInvalidStep = steps.some((step) => step.status === "invalid")

    return repository.createAutomationDryRun(
      input,
      steps,
      hasInvalidStep ? "failed" : "completed",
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
