// Turns a database error into text a person can act on. Messages come from the RPC functions.
const MESSAGES: Record<string, string> = {
  not_signed_in: 'Sign in again to continue.',
  already_linked: 'This account already belongs to a coaching account.',
  not_allowed: 'You do not have permission to do that.',
  not_found: 'That item could not be found.',
  exercise_in_use: 'This exercise is in a workout, a program or a client log, so it cannot be deleted. Remove it from those first.',
  owner_cannot_be_removed: 'The account owner cannot be removed.',
  client_already_joined: 'This client has already joined, so there is no code to change.',
  exercise_not_allowed: 'One of the exercises is not in your library.',
  invalid_input: 'Check the details and try again.',
  invalid_email: 'Enter a valid email address.',
  invalid_name: 'Enter a name, up to 80 characters.',
  already_member: 'That email already belongs to a coach of this account.',
  rate_limited: 'You have sent 10 invites today. Try again tomorrow.',
  invalid_birth_date: 'Enter a date of birth in the past.',
  client_under_18: 'Clients must be 18 or over.',
  outside_window: 'You can log today, yesterday or tomorrow.',
  guardian_consent_required: 'Clients under 18 need guardian consent first. Ask your coach.',
  birth_date_required: 'Add your date of birth in Settings first.',
  confirm_name_mismatch: "The name does not match. Type the client's name exactly as it appears.",
  answer_required: 'Answer every required question.',
  out_of_range: 'One of the numbers is outside the allowed range.',
  invalid_answer: 'Check the answers and try again.',
  already_submitted: 'You have already sent this form for that day. Ask your coach to change it.',
  already_reviewed: 'Your coach has already reviewed this check-in, so it can no longer be changed.',
  form_archived: 'This form is no longer available.',
  client_not_in_account: 'That client belongs to another account.',
  message_required: 'Write a message first.',
  message_too_long: 'Keep the message to 5000 characters.',
  edit_window_closed: 'You can edit or delete a message for 15 minutes after you send it.',
  video_not_found: 'That video could not be found. Send it again.',
  video_already_sent: 'That video was already sent. Record a new one for another client.',
  video_too_long: 'Keep the video to 5 minutes.',
  consent_required: 'Accept the privacy text before you log. Open the Privacy page to accept it.',
  no_active_plan: 'Your coach has not set a nutrition plan yet.',
  invalid_grams: 'Enter grams above 0, up to 5000 for each item.',
  invalid_food: 'Choose a food from the list.',
  future_date: 'You cannot log a day that has not started yet.',
  outside_assignment: 'That day is outside the dates this item is assigned for.',
  assignment_overlaps: 'This client already has this item on overlapping dates. End the other assignment first, or pick other dates.',
};

export function userMessage(error: { message?: string; code?: string } | null, fallback: string): string {
  if (error?.code === '23505') return 'That already exists.';
  if (error?.message && MESSAGES[error.message]) return MESSAGES[error.message];
  return fallback;
}
