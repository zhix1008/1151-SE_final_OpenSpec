import type { Credentials } from 'google-auth-library';
import type pg from 'pg';
import { ensure } from '../errors.js';
import { decrypt, encrypt } from './crypto.js';
import { googleProvider, type GoogleProvider } from './provider.js';

export async function withGoogleConnection<T extends {tokens:Credentials}>(pool:pg.Pool,sessionId:string,work:(tokens:Credentials)=>Promise<T>){
 const row=(await pool.query('SELECT encrypted_tokens FROM google_connections WHERE session_id=$1',[sessionId])).rows[0];
 ensure(row,'GOOGLE_AUTH_REQUIRED','請先授權 Google Sheets',403);
 const result=await work(decrypt<Credentials>(row.encrypted_tokens,sessionId));
 await pool.query('UPDATE google_connections SET encrypted_tokens=$2 WHERE session_id=$1 AND encrypted_tokens=$3',[sessionId,encrypt(result.tokens,sessionId),row.encrypted_tokens]);
 return result;
}
export async function readAuthorizedSheet(pool:pg.Pool,sessionId:string,spreadsheetId:string,ranges?:string[],provider:GoogleProvider=googleProvider){
 const result=await withGoogleConnection(pool,sessionId,tokens=>provider.sheet(tokens,spreadsheetId,ranges));
 return result.snapshot;
}
