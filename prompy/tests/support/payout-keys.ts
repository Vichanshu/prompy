import { constants, createDecipheriv, createPrivateKey, generateKeyPairSync, privateDecrypt } from "node:crypto";

/** A throwaway key pair, and the opening half the admin website does. */
export function testKeys() {
  const pair = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "der" },
  });
  return { publicKey: pair.publicKey.toString("base64"), privateKey: pair.privateKey.toString("base64") };
}

export function openSealed(sealed: string, ownerId: string, privateKey: string): string {
  const [, wrapped, iv, tag, body] = sealed.split(".").map((part) => Buffer.from(part, "base64"));
  const key = createPrivateKey({ key: Buffer.from(privateKey, "base64"), format: "der", type: "pkcs8" });
  const secret = privateDecrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, wrapped!);
  const decipher = createDecipheriv("aes-256-gcm", secret, iv!, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(ownerId));
  decipher.setAuthTag(tag!);
  return Buffer.concat([decipher.update(body!), decipher.final()]).toString("utf8");
}
