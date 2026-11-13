import type pg from 'pg';
import type {Credentials} from 'google-auth-library';
import {transaction} from '../auth.js';
import {ensure} from '../errors.js';
import {decrypt} from './crypto.js';
import {googleProvider,type GoogleProvider} from './provider.js';

export async function revokeConnection(pool:pg.Pool,sessionId:string,provider:GoogleProvider=googleProvider){
 await transaction(pool,async client=>{
  const row=(await client.query('SELECT encrypted_tokens FROM google_connections WHERE session_id=$1 FOR UPDATE',[sessionId])).rows[0];
  ensure(row,'GOOGLE_AUTH_REQUIRED','請先授權 Google Sheets',403);
  await provider.revoke(decrypt<Credentials>(row.encrypted_tokens,sessionId));
  await client.query('DELETE FROM google_connections WHERE session_id=$1',[sessionId]);
  await client.query('DELETE FROM google_oauth_states WHERE session_id=$1',[sessionId]);
 });
}
