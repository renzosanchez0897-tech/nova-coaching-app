// Password rules shared by sign-up, joining and the client's "Change password". Supabase stores at most 72 characters.
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export type PasswordChange = { current: string; next: string; confirm: string };

// Field errors for a password change, keyed by the form's field names. Empty when it can be sent.
export function passwordChangeErrors(input: PasswordChange): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.current === '') errors.currentPassword = 'Enter your current password.';
  if (input.next.length < PASSWORD_MIN) errors.newPassword = `Use at least ${PASSWORD_MIN} characters.`;
  else if (input.next.length > PASSWORD_MAX) errors.newPassword = `Use at most ${PASSWORD_MAX} characters.`;
  else if (input.current !== '' && input.next === input.current) errors.newPassword = 'Choose a password different from your current one.';
  if (!errors.newPassword && input.confirm !== input.next) errors.confirmPassword = 'The two new passwords are not the same.';
  return errors;
}

// Field errors for choosing a new password without the current one, as the reset page does. Same field names.
export function newPasswordErrors(next: string, confirm: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (next.length < PASSWORD_MIN) errors.newPassword = `Use at least ${PASSWORD_MIN} characters.`;
  else if (next.length > PASSWORD_MAX) errors.newPassword = `Use at most ${PASSWORD_MAX} characters.`;
  if (!errors.newPassword && confirm !== next) errors.confirmPassword = 'The two new passwords are not the same.';
  return errors;
}
