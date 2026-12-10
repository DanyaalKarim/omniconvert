/**
 * server/src/utils/cookies.js
 * Cookie names and options (SRS FR-GST-02, FR-AUTH-05, NFR-SEC-03):
 * HttpOnly, SameSite=Lax, Secure in production (browsers accept non-Secure cookies on
 * http://localhost during development).
 */

const AUTH_COOKIE = 'oc_auth';
const GUEST_COOKIE = 'oc_guest';

const AUTH_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // matches the 7-day JWT expiry
const GUEST_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24-hour guest session

function baseOptions(config) {
  return { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/' };
}

const setAuthCookie = (res, config, token) =>
  res.cookie(AUTH_COOKIE, token, { ...baseOptions(config), maxAge: AUTH_MAX_AGE_MS });
const clearAuthCookie = (res, config) => res.clearCookie(AUTH_COOKIE, baseOptions(config));

const setGuestCookie = (res, config, value) =>
  res.cookie(GUEST_COOKIE, value, { ...baseOptions(config), maxAge: GUEST_MAX_AGE_MS });
const clearGuestCookie = (res, config) => res.clearCookie(GUEST_COOKIE, baseOptions(config));

module.exports = {
  AUTH_COOKIE,
  GUEST_COOKIE,
  setAuthCookie,
  clearAuthCookie,
  setGuestCookie,
  clearGuestCookie,
};
