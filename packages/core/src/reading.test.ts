import { expect, it } from 'vitest'
import { isToRead, readingLists } from './reading'

it('toggles reading membership without losing capture labels', () => {
  expect(isToRead({})).toBe(false)
  const source = { lists: ['liked', 'saved'] }
  const queued = { lists: readingLists(source, true) }
  expect(isToRead(queued)).toBe(true)
  expect(readingLists(queued, true)).toEqual(queued.lists)
  expect(readingLists(queued, false)).toEqual(source.lists)
  expect(source.lists).toEqual(['liked', 'saved'])
})
