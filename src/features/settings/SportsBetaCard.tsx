import { useState } from 'react';
import { SectionCard } from '@/components/ui';
import { isAclPathwayEnabled, setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { MiniSwitch } from './catalogShared';

/** Per-device switch for the sports pathway (beta). Remembered in this browser only; off by default. */
export function SportsBetaCard() {
  const [on, setOn] = useState(() => isAclPathwayEnabled());
  return (
    <SectionCard
      id="settings-card-account-sports-beta"
      title="Sports pathway (beta)"
      subtitle="Shows the ACL pathway chip in the assessment. Remembered on this device only."
      action={
        <MiniSwitch
          label="Sports pathway (beta)"
          checked={on}
          onChange={(next) => {
            setOn(next);
            setAclPathwayEnabled(next);
          }}
        />
      }
    >
      <p className="text-sm text-[var(--muted)]">Off by default. Turn it on to try the pathway while it is being reviewed.</p>
    </SectionCard>
  );
}
