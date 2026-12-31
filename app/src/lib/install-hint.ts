// Which install hint to show on a phone browser outside the home-screen app. Null means show nothing.
export type InstallHintPlatform = 'ios' | 'android';

export function installHintPlatform(input: { userAgent: string; standalone: boolean; dismissed: boolean }): InstallHintPlatform | null {
  if (input.standalone || input.dismissed) return null;
  if (/iPhone/.test(input.userAgent)) return 'ios';
  if (/Android/.test(input.userAgent) && /Mobile/.test(input.userAgent)) return 'android';
  return null;
}
