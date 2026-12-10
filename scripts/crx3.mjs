import crypto from "node:crypto";

function encodeVarint(value) {
  const bytes = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function encodeLengthDelimited(fieldNumber, payload) {
  const tag = encodeVarint((fieldNumber << 3) | 2);
  const len = encodeVarint(payload.length);
  return Buffer.concat([tag, len, payload]);
}

export function crxIdToExtensionId(crxIdBytes) {
  const alphabet = "abcdefghijklmnop";
  let out = "";
  for (const byte of crxIdBytes) {
    out += alphabet[(byte >> 4) & 0x0f];
    out += alphabet[byte & 0x0f];
  }
  return out;
}

export function generateCrxKeyPem() {
  const { privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "der" }
  });
  return privateKey;
}

export function packCrx3(zipBuffer, privateKeyPem) {
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  const publicKeyDer = crypto
    .createPublicKey(privateKey)
    .export({ type: "spki", format: "der" });

  const crxId = crypto.createHash("sha256").update(publicKeyDer).digest().subarray(0, 16);
  const signedHeaderData = encodeLengthDelimited(1, crxId);

  const signedHeaderLen = Buffer.alloc(4);
  signedHeaderLen.writeUInt32LE(signedHeaderData.length, 0);

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(Buffer.from("CRX3 SignedData\x00", "ascii"));
  signer.update(signedHeaderLen);
  signer.update(signedHeaderData);
  signer.update(zipBuffer);
  const signature = signer.sign(privateKey);

  const proof = Buffer.concat([
    encodeLengthDelimited(1, publicKeyDer),
    encodeLengthDelimited(2, signature)
  ]);

  const header = Buffer.concat([
    encodeLengthDelimited(2, proof),
    encodeLengthDelimited(10000, signedHeaderData)
  ]);

  const preamble = Buffer.alloc(12);
  preamble.write("Cr24", 0, "ascii");
  preamble.writeUInt32LE(3, 4);
  preamble.writeUInt32LE(header.length, 8);

  return {
    crxBuffer: Buffer.concat([preamble, header, zipBuffer]),
    extensionId: crxIdToExtensionId(crxId)
  };
}
