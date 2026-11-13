import { google } from 'googleapis';
import type { Credentials } from 'google-auth-library';
import type { sheets_v4 } from 'googleapis';
import { ensure, HttpError } from '../errors.js';

export const driveMetadataScope = 'https://www.googleapis.com/auth/drive.metadata.readonly';
export type DriveSearch = { query?: string; pageToken?: string };
type DrivePage = { files: {id:string; name:string}[]; nextPageToken?:string };

export function oauthClient() {
 const {GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,GOOGLE_REDIRECT_URI}=process.env;
 ensure(GOOGLE_CLIENT_ID&&GOOGLE_CLIENT_SECRET&&GOOGLE_REDIRECT_URI,'GOOGLE_NOT_CONFIGURED','請先設定 Google OAuth 環境變數',503);
 return new google.auth.OAuth2(GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,GOOGLE_REDIRECT_URI);
}
export interface GoogleProvider {
 exchange(code:string,verifier:string):Promise<Credentials>;
 listSpreadsheets(tokens:Credentials, search:DriveSearch):Promise<DrivePage & {tokens:Credentials}>;
 sheet(tokens:Credentials,spreadsheetId:string,ranges?:string[]):Promise<{snapshot:any;tokens:Credentials}>;
 revoke(tokens:Credentials):Promise<void>;
 output?:typeof googleOutput;
}
function authorized(tokens:Credentials){const auth=oauthClient();auth.setCredentials(tokens);return auth;}
const googleOutput={
 async find(tokens:Credentials,key:string){
  const drive=google.drive({version:'v3',auth:authorized(tokens)});
  const {data}=await drive.files.list({q:"trashed=false and appProperties has { key='guidedNotes' and value='"+key+"' }",fields:'files(id)'},{timeout:20000});
  return data.files?.[0]?.id??null;
 },
 async create(tokens:Credentials,key:string,name:string){
  const drive=google.drive({version:'v3',auth:authorized(tokens)});
  const {data}=await drive.files.create({requestBody:{name,mimeType:'application/vnd.google-apps.spreadsheet',appProperties:{guidedNotes:key}},fields:'id'},{timeout:20000,retry:false});
  ensure(data.id,'GOOGLE_COPY_UNKNOWN','請查詢副本建立結果',502);return data.id;
 },
 async update(tokens:Credentials,id:string,requests:sheets_v4.Schema$Request[]){
  const sheets=google.sheets({version:'v4',auth:authorized(tokens)});
  await sheets.spreadsheets.batchUpdate({spreadsheetId:id,requestBody:{requests}},{timeout:30000,retry:false});
 }
};
export const googleProvider:GoogleProvider={
 output:googleOutput,
 async listSpreadsheets(tokens,{query,pageToken}){
  const auth=authorized(tokens);
  const filters=["trashed = false", "mimeType = 'application/vnd.google-apps.spreadsheet'"];
  if(query) filters.push("name contains '"+query.replace(/['\\]/g,"\\$&")+"'");
  try {
   const {data}=await google.drive({version:'v3',auth}).files.list({
    q:filters.join(' and '), spaces:'drive', corpora:'user', includeItemsFromAllDrives:true,
    supportsAllDrives:true, orderBy:'modifiedTime desc', pageSize:50, pageToken,
    fields:'nextPageToken,files(id,name)',
   },{timeout:20000});
   const files=(data.files??[]).flatMap(file=>file.id && file.name ? [{id:file.id,name:file.name}] : []);
   return {files,nextPageToken:data.nextPageToken??undefined,tokens:{...tokens,...auth.credentials}};
  } catch(error) {
   const response=(error as {response?:{status?:number;data?:{error?:{details?:{reason?:string}[]}}}}).response;
   if(response?.data?.error?.details?.some(detail=>detail.reason==='SERVICE_DISABLED'))
    throw new HttpError(403,'GOOGLE_DRIVE_DISABLED','請在 OAuth 用戶端的 Google Cloud 專案啟用 Google Drive API，或貼上試算表連結');
   if(response?.status===401||response?.status===403)
    throw new HttpError(403,'GOOGLE_DRIVE_DENIED','無法讀取 Drive 檔案清單，請重新授權 Google 或貼上試算表連結');
   throw new HttpError(502,'GOOGLE_DRIVE_UNAVAILABLE','讀取 Google Drive 失敗，請重試或貼上試算表連結');
  }
 },
 async exchange(code,verifier){
  try{
   const client=oauthClient();
   const {tokens}=await client.getToken({code,codeVerifier:verifier});
   if(tokens.access_token&&!tokens.scope){
    tokens.scope=(await client.getTokenInfo(tokens.access_token)).scopes.join(' ');
   }
   return tokens;
  }
  catch{throw new HttpError(502,'GOOGLE_AUTH_FAILED','Google 授權失敗，請重新授權');}
 },
 async sheet(tokens,spreadsheetId,ranges){
  const auth=oauthClient();auth.setCredentials(tokens);
  try{
   const {data}=await google.sheets({version:'v4',auth}).spreadsheets.get({spreadsheetId,ranges,includeGridData:!!ranges},{timeout:20000,maxContentLength:50*1024*1024});
   return {snapshot:data,tokens:{...tokens,...auth.credentials}};
  }catch(error){
   const response=(error as {response?:{status:number;data?:{error?:{status?:string;message?:string;details?:Array<{reason?:string}>}}}}).response;
   const status=response?.status, remote=response?.data?.error;
   if(remote?.status==='FAILED_PRECONDITION'&&remote.message?.includes('not supported for this document'))
    throw new HttpError(400,'GOOGLE_UNSUPPORTED_DOCUMENT','Google Sheets API 不支援此文件；若為 Excel，請在 Google 試算表選「檔案 → 另存為 Google 試算表」，再使用新文件的連結');
   if(remote?.details?.some(d=>d.reason==='SERVICE_DISABLED'))
    throw new HttpError(403,'GOOGLE_SHEETS_API_DISABLED','請在建立 OAuth 用戶端的 Google Cloud 專案啟用 Google Sheets API');
   throw new HttpError(status===401||status===403?403:502,'GOOGLE_API_FAILED','無法讀取 Google Sheets，請確認授權與範圍後重試');
  }
 },
 async revoke(tokens){
  try{await oauthClient().revokeToken(tokens.refresh_token??tokens.access_token??'');}
  catch{throw new HttpError(502,'GOOGLE_REVOKE_FAILED','Google 撤銷尚未確認，請重試');}
 }
};
