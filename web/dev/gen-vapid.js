// Bildirimler için VAPID anahtar çifti üretir:  node dev/gen-vapid.js
import { generateVapid } from '../src/push.js';
const k = await generateVapid();
console.log('VAPID_PUBLIC  (açık değişken / wrangler.toml [vars]):\n' + k.publicKey + '\n');
console.log('VAPID_PRIVATE (GİZLİ değişken, kimseyle paylaşma):\n' + k.privateKey + '\n');
