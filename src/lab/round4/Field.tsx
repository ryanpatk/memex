import type { RefObject } from 'react';
import { Search, X } from 'lucide-react';
import { Kbd, PlusKey } from './parts';

/**
 * The one form: type to search, + or Enter to save what you typed as a card.
 * Beside the count on a desktop; fixed in thumb reach on a phone.
 */
export function SearchField({
  query,
  setQuery,
  save,
  saved,
  field,
}: {
  query: string;
  setQuery: (query: string) => void;
  save: () => void;
  /** A save just landed: the + shows a check for a moment. */
  saved: boolean;
  field: RefObject<HTMLInputElement | null>;
}) {
  return (
    <form
      className="r4-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label>
        <Search aria-hidden="true" />
        <input
          type="text"
          name="q"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-label="Search or save a card"
          ref={field}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search or save a card…"
        />
        {query ? (
          <button
            type="button"
            className="r4-btn is-icon r4-clear"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              field.current?.focus();
            }}
          >
            <X />
          </button>
        ) : (
          <Kbd>/</Kbd>
        )}
      </label>
      <PlusKey label="Save card" done={saved} />
    </form>
  );
}
