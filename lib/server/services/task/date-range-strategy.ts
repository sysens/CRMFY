/**
 * Strategy Pattern implementation for date range calculations
 * Replaces the switch statement in presetRange() to follow Open/Closed Principle
 */

interface DateBoundaries {
  startOfToday: Date
  startOfTomorrow: Date
  startOfDayAfterTomorrow: Date
  startOfNextWeek: Date
}

export interface DateRangeStrategy {
  calculate(boundaries: DateBoundaries): { gte?: Date; lt?: Date } | undefined
}

export class OverdueStrategy implements DateRangeStrategy {
  calculate(boundaries: DateBoundaries) {
    return { lt: boundaries.startOfToday }
  }
}

export class TodayStrategy implements DateRangeStrategy {
  calculate(boundaries: DateBoundaries) {
    return { gte: boundaries.startOfToday, lt: boundaries.startOfTomorrow }
  }
}

export class TomorrowStrategy implements DateRangeStrategy {
  calculate(boundaries: DateBoundaries) {
    return { gte: boundaries.startOfTomorrow, lt: boundaries.startOfDayAfterTomorrow }
  }
}

export class NextWeekStrategy implements DateRangeStrategy {
  calculate(boundaries: DateBoundaries) {
    return { gte: boundaries.startOfDayAfterTomorrow, lt: boundaries.startOfNextWeek }
  }
}

export class LaterStrategy implements DateRangeStrategy {
  calculate(boundaries: DateBoundaries) {
    return { gte: boundaries.startOfNextWeek }
  }
}

export class DateRangeStrategyFactory {
  private static strategies: Record<string, DateRangeStrategy> = {
    overdue: new OverdueStrategy(),
    today: new TodayStrategy(),
    tomorrow: new TomorrowStrategy(),
    next_week: new NextWeekStrategy(),
    later: new LaterStrategy(),
  }

  static getStrategy(preset: string): DateRangeStrategy | undefined {
    return this.strategies[preset]
  }

  /**
   * Allows adding new strategies at runtime without modifying existing code
   * This makes the system truly open for extension
   */
  static registerStrategy(preset: string, strategy: DateRangeStrategy): void {
    this.strategies[preset] = strategy
  }
}
