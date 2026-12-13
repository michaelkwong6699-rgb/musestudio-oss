import { totp } from './lib/totp.js';
const s = process.argv[2];
if (!s) { console.error('usage: npm run totp -- <base32 secret>'); process.exit(1); }
console.log(totp(s));
