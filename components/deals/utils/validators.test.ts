import { expect, it } from 'vitest'
import { VALIDATION_TITLE_REQUIRED, VALIDATION_TITLE_TOO_LONG } from '../constants'
import { validateDealEdit } from './validators'

it('bitim nomiga server bilan bir xil chegara qo\'yadi', () => {
  const titleError = (title: string) => validateDealEdit({ title, value: '0', stageId: 's1' }).errors?.title

  expect(titleError('   ')).toBe(VALIDATION_TITLE_REQUIRED)
  expect(titleError('a'.repeat(255))).toBeUndefined()
  expect(titleError('a'.repeat(256))).toBe(VALIDATION_TITLE_TOO_LONG)
})
