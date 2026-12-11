import { applyProposal, rejectProposal, type ProposalRepository, type ProposalTarget } from '@memex/core/agent'
import type { InboxProposal } from '@memex/core'
import { changes } from '../data/changes'
import { repository } from '../data/repository'
import { fileIn, updateLink, updateNote, updateTask } from '../data/writes'
import { useRows } from './useRows'

/**
 * Agents' pending Inbox proposals (docs/mcp.md → "Proposals"). Agents write
 * them from elsewhere, so the list also refreshes every minute while open,
 * on top of the usual refetch on focus. Not persisted offline.
 */
export const usePendingProposals = () =>
  useRows<InboxProposal>('proposals', repository.proposals.getPending, { refetchInterval: 60_000 })

/** The Repository as core's applyProposal sees it, every write going through the change log. */
const writer = {
  links: { update: async (id, updates) => updateLink(id, updates) },
  notes: { update: async (id, updates) => updateNote(id, updates) },
  tasks: { update: async (id, updates) => updateTask(id, updates) },
  spaceLinks: { addLinks: async (spaceId, ids) => fileIn(spaceId, 'link', ids) },
  spaceNotes: { addNotes: async (spaceId, ids) => fileIn(spaceId, 'note', ids) },
  spaceTasks: { addTasks: async (spaceId, ids) => fileIn(spaceId, 'task', ids) },
  proposals: { decide: async (id, status) => changes.remove('proposals', id, { status }) },
} as { [K in keyof ProposalRepository]: Partial<Record<keyof ProposalRepository[K], (...args: never[]) => Promise<unknown>>> } as unknown as ProposalRepository

/**
 * Approve (the change is made, and the proposal marked applied) or reject
 * (the item stays as it is; the proposal is kept, marked rejected). It
 * leaves the Inbox at once. Throws when the item it's about is gone.
 */
export const decideProposal = (proposal: InboxProposal, target: ProposalTarget | null, decision: 'apply' | 'reject') =>
  decision === 'apply' ? applyProposal(writer, proposal, target) : rejectProposal(writer, proposal)
