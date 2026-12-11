import { repository } from '../data/repository'
import { useRows } from './useRows'
import type { NoteWithTags } from '@memex/core'

export const useAllNotes = () => useRows<NoteWithTags>('notes', repository.notes.getAll)
