// Pure helpers for registration and account deletion (no React / Firebase, so unit-testable).

export const MIN_USERNAME_LENGTH = 3;
const EARLIEST_BIRTH_YEAR = 1900;

export interface RegistrationForm {
  username: string;
  email: string;
  birthday: string;
  password: string;
  confirmPassword: string;
}

export interface Problem {
  title: string;
  message: string;
}

const invalidDate = (message: string): Problem => ({ title: 'Invalid Date', message });

/** What is wrong with an "MM-DD-YYYY" birthday, or null when it is a real past date. */
const birthdayProblem = (birthday: string, now: Date): Problem | null => {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(birthday);
  if (!match) return invalidDate('Use MM-DD-YYYY format');
  const [month, day, year] = match.slice(1).map(Number);
  if (month < 1 || month > 12) return invalidDate('Month must be between 01 and 12');
  if (day < 1 || day > 31) return invalidDate('Day must be between 01 and 31');
  if (year < EARLIEST_BIRTH_YEAR) return invalidDate(`Year must be ${EARLIEST_BIRTH_YEAR} or later`);
  const date = new Date(year, month - 1, day);
  // Date rolls 02-31 over into March, so a changed month means the day does not exist.
  if (date.getMonth() !== month - 1) return invalidDate('That month does not have that many days');
  if (date > now) return invalidDate('Your birthday can’t be in the future');
  return null;
};

/** First problem with the sign-up form, or null when it can be sent. */
export const validateRegistration = (form: RegistrationForm, now: Date = new Date()): Problem | null => {
  const { username, email, birthday, password, confirmPassword } = form;
  if (!email || !username.trim() || !birthday || !password || !confirmPassword) {
    return { title: 'Error', message: 'Please fill in all fields' };
  }
  if (username.trim().length < MIN_USERNAME_LENGTH) {
    return { title: 'Error', message: `Username must be at least ${MIN_USERNAME_LENGTH} characters` };
  }
  const dateProblem = birthdayProblem(birthday, now);
  if (dateProblem) return dateProblem;
  if (password !== confirmPassword) return { title: 'Error', message: 'Passwords do not match' };
  return null;
};

const SIGN_IN_AGAIN = ['auth/requires-recent-login', 'recent_login_required', 'unauthorized'];
const OFFLINE = ['auth/network-request-failed', 'firestore/unavailable', 'network', 'timeout'];

/**
 * What to tell the reader when deleting their account fails. `partlyRemoved` is true once any
 * of their data has been deleted.
 */
export const deleteAccountProblem = (error: unknown, partlyRemoved: boolean): Problem => {
  const code = (error as { code?: string } | null)?.code ?? '';
  const outcome = partlyRemoved
    ? 'Some of your data was removed, but your account still exists.'
    : 'Your account was not deleted.';
  if (SIGN_IN_AGAIN.includes(code)) {
    return { title: 'Security Check', message: `${outcome} Please log out and log back in, then try again.` };
  }
  return {
    title: 'Could not delete account',
    message: OFFLINE.includes(code)
      ? `${outcome} Check your connection and try again.`
      : `${outcome} Please try again later.`,
  };
};
