/** The panel's tabs, in the address so a refresh stays on the same one. */
export const ADMIN_TABS = ['home', 'clinics', 'messages', 'prices'] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];
export const ADMIN_TAB_LABELS: Record<AdminTab, string> = { home: 'Home', clinics: 'Clinics', messages: 'Messages', prices: 'Prices' };
