/**
 * server/src/utils/commonPasswords.js
 * Passwords of 8+ characters that appear at the top of public breach corpora
 * (SRS FR-AUTH-02). Compared case-insensitively. A larger list or a k-anonymity breach
 * API can replace this in v1 without changing callers.
 */

// prettier-ignore
const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '12345678910', '123123123', '11111111',
  '00000000', '87654321', '11223344', '12341234', '147258369', '159753456', '987654321',
  '88888888', '66666666', '99999999', '55555555', '1q2w3e4r', '1q2w3e4r5t', '1qaz2wsx',
  'q1w2e3r4', 'zaq12wsx', 'qwertyui', 'qwertyuiop', 'qwerty123', 'qwerty1234', 'asdfghjk',
  'asdfghjkl', 'zxcvbnm1', 'abcd1234', 'abc12345', 'abcdefgh', 'password', 'password1',
  'password12', 'password123', 'password!', 'passw0rd', 'p@ssw0rd', 'p@ssword', 'pa$$word',
  'iloveyou', 'iloveyou1', 'sunshine', 'princess', 'football', 'baseball', 'superman',
  'starwars', 'trustno1', 'whatever', 'letmein1', 'welcome1', 'welcome123', 'admin123',
  'administrator', 'changeme', 'computer', 'internet', 'michelle', 'jennifer', 'babygirl',
  'liverpool', 'chelsea1', 'arsenal1', 'pakistan', 'pakistan123', 'karachi1', 'lahore123',
  'islamabad', 'mustang1', 'shadow12', 'master12', 'dragon12', 'monkey12', 'charlie1',
  'blink182', 'chocolate', 'butterfly', 'samsung1', 'whatsapp', 'facebook', 'google123',
  'omniconvert', 'omniconvert1', 'test1234', 'testtest', 'aa123456', 'a1234567',
  'qwer1234', 'q1w2e3r4t5', 'secret123', 'hello123', 'loveyou1', 'fuckyou1', 'killer12',
  'hunter12', 'access14', 'sunshine1', 'flower12', 'freedom1', 'ginger12', 'jordan23',
]);

const isCommonPassword = (password) => COMMON_PASSWORDS.has(String(password).toLowerCase());

module.exports = { isCommonPassword };
