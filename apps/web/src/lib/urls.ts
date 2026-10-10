export const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3001";
export const ESTIMATOR_URL = `${APP_URL}/estimate`;
/** The public Founding Creator Program application — lives in apps/app (the only app with database access, see docs/decisions/0002-app-separation.md). */
export const CREATOR_JOIN_URL = `${APP_URL}/creators/join`;
/** Business owner sign-in — apps/app's authenticated dashboard, not the customer estimator above. */
export const LOGIN_URL = `${APP_URL}/login`;
export const SIGNUP_URL = `${APP_URL}/signup`;
/** Dashboard Settings — includes the Danger Zone self-service account deletion flow. */
export const SETTINGS_URL = `${APP_URL}/dashboard/settings`;
