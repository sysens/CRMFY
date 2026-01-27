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

export function getStatusFromStageType(stageType: string | null): DealStatus {
  if (stageType === StageType.WON) return DealStatus.WON
  if (stageType === StageType.LOST) return DealStatus.LOST
  return DealStatus.OPEN
}

export function isClosingStatus(status: DealStatus | string): boolean {
  return status === DealStatus.WON || status === DealStatus.LOST
}
