import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { generateCrxKeyPem, packCrx3 } from "../scripts/crx3.mjs";

test("packCrx3 creates a valid CRX3 archive with deterministic extension ID", () => {
  const keyPem = generateCrxKeyPem();
  const fakeZip = Buffer.from("PK\x03\x04fake-zip-payload");

  const first = packCrx3(fakeZip, keyPem);
  const second = packCrx3(fakeZip, keyPem);

  assert.equal(first.extensionId, second.extensionId);
  assert.match(first.extensionId, /^[a-p]{32}$/);

  const buf = first.crxBuffer;
  assert.equal(buf.subarray(0, 4).toString("ascii"), "Cr24");
  assert.equal(buf.readUInt32LE(4), 3);

  const headerLen = buf.readUInt32LE(8);
  assert.ok(headerLen > 256);
  assert.deepEqual(buf.subarray(12 + headerLen), fakeZip);

  // Verify the RSA key is valid and matches public key hash
  const pubDer = crypto.createPublicKey(keyPem).export({ type: "spki", format: "der" });
  assert.ok(buf.subarray(12, 12 + headerLen).includes(pubDer));
});
