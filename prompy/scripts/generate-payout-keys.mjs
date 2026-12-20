// Prints a new payout key pair. Put the public key in prompy/.env and the
// private key only in prompy_admin's environment. Keep a safe copy: without the
// private key, saved payout details cannot be read.
import { generateKeyPairSync } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 3072,
  publicKeyEncoding: { type: "spki", format: "der" },
  privateKeyEncoding: { type: "pkcs8", format: "der" },
});
console.log(`prompy:        PAYOUT_PUBLIC_KEY=${publicKey.toString("base64")}`);
console.log(`prompy_admin:  PAYOUT_PRIVATE_KEY=${privateKey.toString("base64")}`);
