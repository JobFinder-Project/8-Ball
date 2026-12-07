import { expect, it } from 'vitest';
import { run } from '../../../scripts/sbp2/run';
import { analyze } from '../../../scripts/sbp2/analyze';
import { contactSignature } from '../../../scripts/sbp3/statistics';

it('análise compacta preserva transferência inicial e não confunde pares deformáveis com grupos rígidos', () => {
  const full = run('V7', 1, 0.05, true);
  const compact = {
    ...full,
    contacts: full.contacts.map((c) => ({ ...c, states: undefined })),
    frames: full.frames.filter((f) => f.time >= 0.25),
  };
  const first = analyze([full]).firstContacts[0]!;
  const reduced = analyze([compact]).firstContacts[0]!;
  expect(reduced.rowTransfer).toEqual(first.rowTransfer);
  expect(first.pairs).toBeGreaterThan(1);
  expect(first.solver).toBe('compliant');
  expect(first.initiallyResting).toBeNull();
  expect(first.restingZeroTarget).toBeNull();
  expect(first.iterations).toBe(full.contacts.find((c) => c.solver === 'compliant')!.iterations);
  expect(contactSignature(compact)).toBe(contactSignature(full));
  expect(contactSignature({ ...compact, contacts: [...compact.contacts].reverse() })).toBe(
    contactSignature(full),
  );
});
