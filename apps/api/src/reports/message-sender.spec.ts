import { describe, expect, it } from 'vitest';
import { senderNameAndRole } from './message-sender.js';

describe('senderNameAndRole', () => {
  it('never shows the address of a researcher who gave no name (DEC-042)', () => {
    for (const actor of ['HUNTER', 'GUEST']) {
      const shown = senderNameAndRole(actor, { fullName: null, email: 'alex@research.test' });
      expect(shown.name).toBe('Researcher');
      expect(JSON.stringify(shown)).not.toContain('alex');
    }
  });

  it('shows the name a researcher chose, and still tells teammates apart', () => {
    expect(senderNameAndRole('HUNTER', { fullName: 'Alex R.', email: 'a@b.test' }).name).toBe('Alex R.');
    expect(senderNameAndRole('DEFENDER', { fullName: null, email: 'dana@team.test' }).name).toBe('dana');
  });
});
