/**
 * Knee extension is stored as the joint angle: below zero is short of straight, above zero is past straight. Nobody types
 * that sign: a figure is typed as plain degrees and its direction is said (short of straight unless changed), the same way
 * on the Range of motion card and in the ACL goals list. This file is the one place that knows the two are related. Pure.
 */
export type ExtensionDirection = 'short' | 'past';

interface RomLike { movement: string; region?: string }

/** A knee extension row of the Range of motion card (not the prone hang, the extensor lag, or a "Hyperextension" row). */
export function isKneeExtension(row: RomLike): boolean {
  if (!/extension/i.test(row.movement) || /prone hang|hyper/i.test(row.movement)) return false;
  return row.region ? row.region === 'Knee' : /knee/i.test(row.movement);
}

/** The angle to store for a typed figure. A minus sign is ignored: the direction says which way. */
export function extensionAngle(typed: number, direction: ExtensionDirection): number {
  const n = Math.abs(typed);
  return n === 0 ? 0 : direction === 'past' ? n : -n;
}

/** Which way a stored angle goes; null at straight, where there is no direction. */
export function extensionDirection(angle: number | undefined): ExtensionDirection | null {
  return angle === undefined || angle === 0 ? null : angle < 0 ? 'short' : 'past';
}

/** "lacks 5°", "5° hyperextension", "0°": for pins and "last" values on screen (prints keep the signed angle). */
export function extensionText(angle: number): string {
  return angle < 0 ? `lacks ${-angle}°` : angle > 0 ? `${angle}° hyperextension` : '0°';
}
