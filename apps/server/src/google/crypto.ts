import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { ensure } from '../errors.js';

function key() {
 const hex=process.env.TOKEN_ENCRYPTION_KEY;
 ensure(hex && /^[a-fA-F0-9]{64}$/.test(hex),'GOOGLE_NOT_CONFIGURED','TOKEN_ENCRYPTION_KEY 必須為 64 個十六進位字元',503);
 return Buffer.from(hex,'hex');
}
export function encrypt(value:unknown,sessionId:string) {
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
 cipher.setAAD(Buffer.from(sessionId));
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),ciphertext.toString('base64url')].join('.');
}
export function decrypt<T>(encrypted:string,sessionId:string):T {
 const [version,iv,tag,text]=encrypted.split('.');
 ensure(version==='v1'&&iv&&tag&&text,'TOKEN_INVALID','Google 授權資料無法解密，請重新授權',503);
 const cipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'base64url'));
 cipher.setAAD(Buffer.from(sessionId));cipher.setAuthTag(Buffer.from(tag,'base64url'));
 return JSON.parse(Buffer.concat([cipher.update(Buffer.from(text,'base64url')),cipher.final()]).toString('utf8'));
}
