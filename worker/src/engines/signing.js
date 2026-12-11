/**
 * worker/src/engines/signing.js
 * The certificate used for digital signatures (Sign PDF, SRS T30).
 *
 * Production: set SIGNING_P12_BASE64 (a PKCS#12 file, base64) and SIGNING_P12_PASSWORD. A
 * certificate from a CA on the Adobe Approved Trust List (AATL) makes signatures show as
 * trusted in Acrobat.
 *
 * Without one, the worker makes a self-signed certificate once per process. Signatures made
 * with it are real (any later change to the file is detected) but readers show the signer as
 * "not verified", and the result says so.
 */

const forge = require('node-forge');

const SELF_SIGNED_NAME = 'OmniConvert (self-signed)';

/** @returns {{ p12: Buffer, passphrase: string, selfSigned: boolean }} */
function makeSelfSigned() {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = `01${forge.util.bytesToHex(forge.random.getBytesSync(15))}`;
  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 60_000);
  cert.validity.notAfter = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const attrs = [
    { name: 'commonName', value: SELF_SIGNED_NAME },
    { name: 'organizationName', value: 'OmniConvert' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const passphrase = forge.util.bytesToHex(forge.random.getBytesSync(16));
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], passphrase, {
    algorithm: '3des',
  });
  return {
    p12: Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary'),
    passphrase,
    selfSigned: true,
  };
}

/** Reads the certificate's common name, to name the signer when the user gives no name. */
function certificateName(p12, passphrase) {
  const asn1 = forge.asn1.fromDer(p12.toString('binary'));
  const parsed = forge.pkcs12.pkcs12FromAsn1(asn1, passphrase);
  const bags = parsed.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const cert = bags[0]?.cert;
  return cert?.subject.getField('CN')?.value ?? null;
}

/**
 * @param {{ p12Base64?: string|null, p12Password?: string|null }} settings
 * @returns {() => { p12: Buffer, passphrase: string, selfSigned: boolean, name: string|null }}
 */
function createCertificateSource({ p12Base64 = null, p12Password = null } = {}) {
  let cached = null;
  return () => {
    if (cached) return cached;
    if (p12Base64) {
      const p12 = Buffer.from(p12Base64, 'base64');
      const passphrase = p12Password ?? '';
      cached = { p12, passphrase, selfSigned: false, name: certificateName(p12, passphrase) };
    } else {
      cached = { ...makeSelfSigned(), name: SELF_SIGNED_NAME };
    }
    return cached;
  };
}

module.exports = { createCertificateSource, makeSelfSigned, certificateName, SELF_SIGNED_NAME };
