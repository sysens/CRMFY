export enum DealStatus {
  OPEN = 'open',
  WON = 'won',
  LOST = 'lost',
}

export enum StageType {
  NORMAL = 'normal',
  WON = 'won',
  LOST = 'lost',
}

/**
 * Yangi yoki ko'chirilgan bitimning ustundagi joyi: eng tepa. Teng boardOrder'larda bosqichga
 * oxirgi kelgani birinchi turadi (stageChangedAt desc), shuning uchun boshqa kartalarni surish shart emas.
 */
export const BOARD_TOP_ORDER = 0

export function getStatusFromStageType(stageType: string | null): DealStatus {
  if (stageType === StageType.WON) return DealStatus.WON
  if (stageType === StageType.LOST) return DealStatus.LOST
  return DealStatus.OPEN
}

export function isClosingStatus(status: DealStatus | string): boolean {
  return status === DealStatus.WON || status === DealStatus.LOST
}
