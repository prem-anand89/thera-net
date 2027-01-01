/** What this device is, for steps that differ by device (adding the app to the home screen, alerts). */
type Nav = Pick<Navigator, 'userAgent' | 'maxTouchPoints'>;
const nav = (): Nav => (typeof navigator === 'undefined' ? { userAgent: '', maxTouchPoints: 0 } : navigator);

/** iPhone or iPad. An iPad's Safari calls itself a Mac, but a Mac has no touch screen. */
export const isAppleTouch = (n: Nav = nav()): boolean => /iphone|ipad|ipod/i.test(n.userAgent) || (/macintosh/i.test(n.userAgent) && n.maxTouchPoints > 1);
/** A phone or tablet, where the app belongs on the home screen. */
export const isHandheld = (n: Nav = nav()): boolean => isAppleTouch(n) || /android/i.test(n.userAgent);
