/**
 * server/src/services/googleService.js
 * Sign in with Google (SRS FR-AUTH-12): OAuth 2.0 authorization code flow with PKCE and the
 * OpenID Connect ID token. The ID token's signature is checked against Google's published
 * keys; issuer, audience, expiry and the nonce are checked too, and only verified emails count.
 * Everything Google-specific lives here, so tests can swap the network for a stand-in.
 */

const crypto = require('crypto');
const { createRemoteJWKSet, jwtVerify } = require('jose');

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

class GoogleSignInError extends Error {
  constructor(reason) {
    super(`Google sign-in failed: ${reason}`);
    this.name = 'GoogleSignInError';
    this.reason = reason;
  }
}

const randomValue = () => crypto.randomBytes(32).toString('base64url');
const challengeOf = (verifier) => crypto.createHash('sha256').update(verifier).digest('base64url');

/**
 * @param {{ clientId: string, clientSecret: string }} google
 * @param {{ redirectUri: string, fetchImpl?: typeof fetch, keys?: Function }} options
 *   keys: a jose key resolver (Google's live key set by default)
 */
function createGoogleClient(google, { redirectUri, fetchImpl = fetch, keys } = {}) {
  const keySet = keys ?? createRemoteJWKSet(new URL(JWKS_URL));

  /** A fresh login attempt: where to send the browser, and what to remember until it returns. */
  function begin() {
    const state = randomValue();
    const nonce = randomValue();
    const verifier = randomValue();
    const url = new URL(AUTH_ENDPOINT);
    url.search = new URLSearchParams({
      client_id: google.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: challengeOf(verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return { url: url.toString(), state, nonce, verifier };
  }

  /**
   * Exchanges the code Google sent back for a verified identity.
   * @returns {Promise<{ sub: string, email: string, name: string|null }>}
   */
  async function finish({ code, verifier, nonce }) {
    let response;
    try {
      response = await fetchImpl(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: google.clientId,
          client_secret: google.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GoogleSignInError('token endpoint unreachable');
    }
    if (!response.ok) throw new GoogleSignInError(`token endpoint answered ${response.status}`);
    const body = await response.json().catch(() => ({}));
    if (typeof body.id_token !== 'string') throw new GoogleSignInError('no ID token');

    let claims;
    try {
      ({ payload: claims } = await jwtVerify(body.id_token, keySet, {
        issuer: ISSUERS,
        audience: google.clientId,
        algorithms: ['RS256'],
        clockTolerance: 30,
      }));
    } catch {
      throw new GoogleSignInError('ID token not valid');
    }
    if (claims.nonce !== nonce) throw new GoogleSignInError('nonce mismatch');
    if (typeof claims.sub !== 'string' || typeof claims.email !== 'string') {
      throw new GoogleSignInError('ID token without subject or email');
    }
    if (claims.email_verified !== true) throw new GoogleSignInError('email not verified');
    return {
      sub: claims.sub,
      email: claims.email.trim().toLowerCase(),
      name: typeof claims.name === 'string' ? claims.name.trim() || null : null,
    };
  }

  return { begin, finish };
}

module.exports = { createGoogleClient, GoogleSignInError, TOKEN_ENDPOINT, AUTH_ENDPOINT };
