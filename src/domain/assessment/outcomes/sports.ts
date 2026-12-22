/**
 * Sports questionnaires (sports spec section 8). Entered as a total from the athlete's own completed form: this file
 * holds no question wording, so nothing here can misquote a licensed instrument. When the official forms are added,
 * each scale gains its `items` and the same row offers "Fill in" next to "Enter total"; stored scores do not change.
 * Cut-offs come from the sports rules (`domain/sports/aclTemplate.ts`), the one place they live.
 */
import { ACL_RSI, TSK11_WARN_ABOVE } from '@/domain/sports/aclTemplate';
import type { OutcomeScale } from './types';

export const SPORTS_SCALES: readonly OutcomeScale[] = [
  {
    id: 'aclrsi',
    short: 'ACL-RSI',
    name: 'ACL Return to Sport after Injury scale (psychological readiness)',
    kind: 'questionnaire',
    lens: 'sports',
    direction: 'higher',
    min: 0,
    max: 100,
    unit: '/100',
    mcid: ACL_RSI.realChange,
    source: 'Webster KE, Feller JA, Lambros C. Phys Ther Sport 2008;9:9–15 (total entered from the athlete\'s form)',
    verified: true,
    band: (s) =>
      s < ACL_RSI.redBelow ? { label: 'low confidence', tone: 'concern' }
      : s <= ACL_RSI.greenAbove ? { label: 'moderate confidence', tone: 'neutral' }
      : { label: 'good confidence', tone: 'clear' },
  },
  {
    id: 'tsk11',
    short: 'TSK-11',
    name: 'Tampa Scale of Kinesiophobia (11 items)',
    kind: 'questionnaire',
    lens: 'sports',
    direction: 'lower',
    min: 11,
    max: 44,
    unit: '/44',
    source: 'Woby SR, et al. Pain 2005;117:137–144 (total entered from the athlete\'s form)',
    verified: true,
    band: (s) => (s > TSK11_WARN_ABOVE ? { label: 'high fear of movement', tone: 'concern' } : { label: 'low fear of movement', tone: 'clear' }),
  },
  {
    id: 'koos',
    short: 'KOOS',
    name: 'Knee injury and Osteoarthritis Outcome Score (the subscale or summary you track)',
    kind: 'questionnaire',
    lens: 'sports',
    direction: 'higher',
    min: 0,
    max: 100,
    unit: '/100',
    source: 'Roos EM, Lohmander LS. Health Qual Life Outcomes 2003;1:64 (score entered from the athlete\'s form)',
    verified: true,
  },
  {
    id: 'ikdc',
    short: 'IKDC',
    name: 'IKDC Subjective Knee Form',
    kind: 'questionnaire',
    lens: 'sports',
    direction: 'higher',
    min: 0,
    max: 100,
    unit: '/100',
    source: 'Irrgang JJ, et al. Am J Sports Med 2001;29:600–613 (score entered from the athlete\'s form)',
    verified: true,
  },
];
