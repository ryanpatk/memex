// What a walker reads off one of your lists on a platform, before it is sent
// to memex-api's batch route (docs/extension-sync.md).
import type { CapturePayload } from '@/utils/types';

export interface SyncItem extends Omit<CapturePayload, 'list' | 'capturedBy'> {
  url: string;
  sourceId: string;
  lists: string[];
  /** When the post, video, pin or article was published (ISO), when the platform says so. */
  postedAt?: string;
  /** When you saved it on the platform (ISO), only when the platform says so (a Pinterest save). Never on X. */
  platformSavedAt?: string;
}

/** One page of a list: its items newest first, where the next page starts, and whether this was the last. */
export interface SyncPage {
  items: SyncItem[];
  /** X's bottom cursor, Pinterest's bookmark, YouTube's continuation token. */
  cursor: string | null;
  end: boolean;
}

export const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
export const str = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
