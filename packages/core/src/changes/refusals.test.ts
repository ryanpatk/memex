import { describe, expect, it } from 'vitest';
import { rolledBackMessage, staysOnScreen } from './refusals';

const change = (table: 'notes' | 'tasks' | 'links' | 'spaceLinks' | 'spaces' | 'jots', kind: 'create' | 'update' | 'delete', fields = {}) => ({ table, kind, fields });

describe('when the server says no', () => {
  it('never throws away what you wrote', () => {
    for (const c of [change('notes', 'update', { body: 'x' }), change('tasks', 'create'), change('spaces', 'update', { name: 'x' }), change('jots', 'update', { body: 'x' }), change('links', 'create')]) {
      expect(staysOnScreen(c)).toBe(true);
      expect(rolledBackMessage(c)).toContain('still here');
    }
  });

  it('puts the rest back, and says so', () => {
    for (const c of [change('notes', 'delete'), change('tasks', 'update', { is_done: true }), change('spaceLinks', 'create'), change('spaceLinks', 'delete'), change('links', 'update', { is_super_favorite: true }), change('jots', 'update', { profile_id: 's' }), change('spaces', 'update', { position: 2 })]) {
      expect(staysOnScreen(c)).toBe(false);
      expect(rolledBackMessage(c)).toMatch(/back|as it was/);
    }
  });

  it('keeps quiet about a page’s own title', () => {
    expect(rolledBackMessage({ ...change('links', 'update', { title: 'x' }), quiet: true })).toBeNull();
  });
});
