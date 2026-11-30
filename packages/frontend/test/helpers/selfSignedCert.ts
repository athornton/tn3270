/**
 * A throwaway self-signed TLS server identity, made fresh in memory for each call.
 *
 * ## WHY IT IS GENERATED, NOT A FIXTURE
 *
 * A committed key pair -- even a test-only one -- is a private key in the repository, and the
 * owner does not want one there (2026-11-30). Node makes the KEY (`generateKeyPairSync`) but has
 * no API that makes a CERTIFICATE, and shelling out to `openssl` would tie the test to a tool the
 * Windows runners do not reliably have on PATH. So the certificate is assembled here: the
 * smallest X.509 a TLS server will present, nothing a verifying client would accept.
 *
 * ## WHAT IT IS
 *
 * A v1 certificate (no extensions) for `CN=tn3270 test`, P-256, signed by its own key with
 * ecdsa-with-SHA256. `generateKeyPairSync` exports the SubjectPublicKeyInfo already DER-encoded,
 * and `crypto.sign` returns the ECDSA signature in the DER `SEQUENCE { r, s }` form X.509 wants,
 * so the only encoding done by hand is the certificate's own frame. It is meant for
 * `verify: false` (`-noverifycert`), which checks neither the chain nor the name.
 */
import { generateKeyPairSync, sign } from 'node:crypto';

function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const n = body.length;
  const len = n < 0x80 ? Buffer.from([n])
    : n < 0x100 ? Buffer.from([0x81, n])
      : Buffer.from([0x82, n >> 8, n & 0xff]);
  return Buffer.concat([Buffer.from([tag]), len, body]);
}

const SEQ = 0x30;
/** 1.2.840.10045.4.3.2, ecdsa-with-SHA256. */
const ECDSA_SHA256 = der(SEQ, Buffer.from('06082a8648ce3d040302', 'hex'));

export function selfSignedCert(): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const name = der(SEQ, der(0x31, der(SEQ,
    Buffer.from('0603550403', 'hex'),                    // 2.5.4.3, commonName
    der(0x0c, Buffer.from('tn3270 test')))));            // UTF8String
  const tbs = der(SEQ,
    der(0x02, Buffer.from([0x01])),                      // serialNumber 1
    ECDSA_SHA256,
    name,                                                // issuer
    der(SEQ,                                             // validity
      der(0x17, Buffer.from('250101000000Z')),           // UTCTime
      der(0x18, Buffer.from('29991231235959Z'))),        // GeneralizedTime
    name,                                                // subject
    publicKey.export({ type: 'spki', format: 'der' }));
  const signature = sign('sha256', tbs, privateKey);
  const certDer = der(SEQ, tbs, ECDSA_SHA256, der(0x03, Buffer.from([0x00]), signature));
  const b64 = certDer.toString('base64').replace(/.{1,64}/g, '$&\n');
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    cert: `-----BEGIN CERTIFICATE-----\n${b64}-----END CERTIFICATE-----\n`,
  };
}
