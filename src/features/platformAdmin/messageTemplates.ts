import type { BroadcastKind } from '@/services/platformAdminService';

/**
 * Starting points for Messages. The owner edits them before sending. {name} and {clinic} are filled in by the server;
 * anything in [square brackets] is for the owner to replace, and Send waits until none is left.
 */
export interface MessageTemplate {
  name: string;
  kind: BroadcastKind;
  subject: string;
  body: string;
}

const message = (...paragraphs: string[]) => ['Hi {name},', ...paragraphs, 'Reply here if you need help.\nTheraNet'].join('\n\n');

export const messageTemplates = (origin: string): MessageTemplate[] => [
  {
    name: 'Something new',
    kind: 'news',
    subject: 'New on TheraNet: [what is new]',
    body: message('You can now [what you can do].', 'Where to find it: [screen or button].'),
  },
  {
    name: 'Add the app again (new icon)',
    kind: 'notice',
    subject: 'Get the new TheraNet icon',
    // Removing an installed app can take what has not synced with it.
    body: message(
      'TheraNet has a new logo. To see it on your home screen, add the app again.',
      'First, on each device, connect to the internet, open TheraNet and check that everything has synced. Anything not yet synced can be lost when the app is removed.',
      `Then remove the TheraNet icon, open ${origin} in your browser and choose "Add to Home Screen" (or "Install app"). Sign in as usual.`
    ),
  },
  {
    name: 'Terms are changing',
    kind: 'notice',
    subject: 'Our Terms change on [date]',
    body: message(
      'We are updating our Terms from [date, at least 30 days from today].',
      'What changes: [the change in one or two lines].',
      'You can read the full Terms at https://theranet.in/terms. If you have a question or a concern, just reply to this email and we will help.'
    ),
  },
  {
    name: 'Planned maintenance',
    kind: 'notice',
    subject: 'TheraNet maintenance on [date]',
    body: message('TheraNet may not work on [date] from [time] to [time] (India time) while we do some maintenance.', 'Please finish and sync your work before then.'),
  },
  {
    name: 'Help getting started',
    kind: 'news',
    subject: 'Can we help you set up {clinic}?',
    body: message('You set up {clinic} on TheraNet and we would like to help you get going.', 'Start by adding one patient and logging one visit. If you want, we can show you in a short call. Just tell us a good time.'),
  },
  {
    name: 'Ask for feedback',
    kind: 'news',
    subject: 'How is TheraNet working for {clinic}?',
    body: message('We would like to know what works well for {clinic} and what gets in your way.', 'Just reply with a line or two. We read every answer.'),
  },
];
