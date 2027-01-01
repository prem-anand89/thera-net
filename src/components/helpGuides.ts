import type { PlanFeature } from '@/domain/plans';

/** Short how-tos in Help. Each names what is on screen, so change it here when a button or tab is renamed. */
export interface Guide {
  title: string;
  /** Other words people may type. */
  words: string;
  steps: string[];
  /** Said under the steps when the clinic's plan does not have it. */
  needs?: PlanFeature;
}

export const GUIDES: Guide[] = [
  { title: 'Add TheraNet to your home screen', words: 'install app icon iphone ipad android', steps: ['iPhone or iPad: tap Share, then “Add to Home Screen”.', 'Android: open the browser’s menu, then “Install app”.', 'Open TheraNet from its new icon and sign in once more.'] },
  { title: 'Turn on alerts', words: 'notifications push booking', steps: ['Open the account menu, then Alert settings.', 'Press “Turn on notifications” and choose Allow.', 'On an iPhone or iPad, add TheraNet to the home screen first.'] },
  { title: 'Set up your clinic', words: 'start settings services prices address hours', steps: ['Open the account menu, then Clinic settings.', 'General has your clinic’s name, address and phone.', 'Services & treatments has what you offer and its price.', 'Hours & booking has when you are open.'] },
  { title: 'Log a visit', words: 'new patient payment session', steps: ['Press + and choose the patient, or add a new one there.', 'Choose the service and how it was paid.', 'Save. The visit is on your Workspace, under today’s visits.'] },
  { title: 'Give a bill', words: 'invoice receipt print whatsapp', needs: 'invoicing', steps: ['On Workspace, find the visit.', 'Press Give bill.', 'Print it or send it on WhatsApp.'] },
  { title: 'Add your team', words: 'invite staff therapist front desk login', steps: ['Open Team, then Staff.', 'Press “+ Add staff” and choose what they do.', 'To let them sign in themselves, invite them to log in with their email.'] },
  { title: 'See or change your plan', words: 'upgrade pay price subscription limit', steps: ['Open the account menu and press See plans.', 'Choose a plan, then pay by UPI.', 'Press “I have paid” there, and the plan starts.'] },
  { title: 'Take online bookings', words: 'link website patients request slot', needs: 'booking', steps: ['Open Clinic settings, then Hours & booking.', 'Under Online booking page, turn on “Let patients book online”.', 'Copy the link and share it with your patients.'] },
  { title: 'Work without internet', words: 'offline sync connection', steps: ['Patients, visits, payments and notes work offline and are kept on this device.', 'They sync by themselves when the internet is back.', 'Giving a bill needs the internet, so that bill numbers stay in order.'] },
  { title: 'Choose who can give bills', words: 'permission billing access invoices', needs: 'invoicing', steps: ['Open Clinic settings, then Payments & billing.', 'Under Invoicing, set “Who can issue invoices”.'] },
  { title: 'Add a second clinic', words: 'branch another switch', steps: ['Tap your clinic’s name at the top, then “Add another clinic”.', 'It starts empty, with its own plan, team and patients.', 'Switch between your clinics from the same menu.'] },
];

export const findGuides = (text: string): Guide[] => {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return GUIDES.filter((g) => words.every((w) => `${g.title} ${g.words}`.toLowerCase().includes(w)));
};
