'use strict';

/**
 * Website proxy support (deployment without a shared custom domain).
 *
 * When the website forwards /api/v1/* to this API from its own address, every request reaches the
 * API from the website server, so req.ip would be the same for all visitors and rate limits and
 * guest limits would be shared. The website therefore sends the visitor's address in
 * X-OmniConvert-Client-IP together with a shared key (WEB_PROXY_KEY). The address is used only
 * when the key matches; otherwise both headers are ignored, so nobody can choose their own address.
 */
const crypto = require('node:crypto');
const net = require('node:net');

const KEY_HEADER = 'x-omniconvert-proxy-key';
const IP_HEADER = 'x-omniconvert-client-ip';

function sameKey(given, expected) {
  if (typeof given !== 'string') return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function createProxiedClient(config) {
  const key = config.webProxyKey;
  return function proxiedClient(req, _res, next) {
    if (key && sameKey(req.get(KEY_HEADER), key)) {
      const ip = (req.get(IP_HEADER) || '').trim();
      if (net.isIP(ip)) Object.defineProperty(req, 'ip', { value: ip, configurable: true });
      req.viaWebProxy = true;
    }
    next();
  };
}

module.exports = { createProxiedClient, KEY_HEADER, IP_HEADER };
