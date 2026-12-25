import { describe, expect, it } from 'vitest';
import { adminCountNote, countAdmins } from './adminCount';

describe('adminCountNote', () => {
  it('says nothing while there are fewer than three admins, and names the number after that', () => {
    expect(adminCountNote(0)).toBeNull();
    expect(adminCountNote(2)).toBeNull();
    expect(adminCountNote(3)).toMatch(/already has 3 admins/);
  });
  it('counts admins only, and none before the list has loaded', () => {
    expect(countAdmins([{ role: 'admin' }, { role: 'manager' }, { role: 'admin' }])).toBe(2);
    expect(countAdmins(null)).toBe(0);
  });
});
