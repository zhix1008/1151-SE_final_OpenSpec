import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import { MulterError } from 'multer';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { ZodError } from 'zod';
import type pg from 'pg';
import { authRouter, originAllowed } from './auth.js';
import { HttpError } from './errors.js';
import { googleRouter } from './google/routes.js';
import { googleProvider,type GoogleProvider } from './google/provider.js';
import { ClassroomEngine } from './classroom/engine.js';
export function createApp(pool: pg.Pool,onRevoke:(id:string)=>void=()=>{},google:GoogleProvider=googleProvider) {
 const app = express(); app.disable('x-powered-by');
 app.use(helmet({contentSecurityPolicy:process.env.NODE_ENV==='production'?undefined:false}));
 app.use(cookieParser());app.use(express.json({limit:'1mb'}));
 const engine=new ClassroomEngine(pool);app.locals.engine=engine;
 app.use(engine.middleware);
 app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ status: 'ok', database: 'connected' }); }
  catch { res.status(503).json({ code: 'DATABASE_UNAVAILABLE', message: '資料庫暫時無法連線' }); }
 });
 app.use('/api',(req,res,next)=>{
  if(!['GET','HEAD','OPTIONS'].includes(req.method) && (!originAllowed(req.headers.origin)||!(req.is('application/json') || ((req.path.endsWith('/imports')||req.path.endsWith('/imports/worksheets')) && req.is('multipart/form-data'))))) {
   res.status(403).json({code:'ORIGIN_REJECTED',message:'請從教室頁面執行操作'});return;
  }next();
 });
 app.post(['/api/join','/api/sessions'],rateLimit({windowMs:60000,limit:60,standardHeaders:true,legacyHeaders:false,message:{code:'RATE_LIMIT',message:'操作過於頻繁，請稍後重試'}}));
 app.post('/api/teacher/login',rateLimit({windowMs:60000,limit:10,skipSuccessfulRequests:true,standardHeaders:true,legacyHeaders:false,message:{code:'RATE_LIMIT',message:'嘗試次數過多，請稍後再登入'}}));
 app.use('/api',googleRouter(pool,google));
 app.use('/api',authRouter(pool,onRevoke,engine));
 app.use('/api', (_req, res) => { res.status(404).json({ code: 'NOT_FOUND', message: '找不到此操作' }); });
 app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  if(error instanceof MulterError){res.status(error.code==='LIMIT_FILE_SIZE'?413:400).json({code:'UPLOAD_REJECTED',message:'上傳檔案超過限制或格式不正確'});return;}
  if(error instanceof ZodError) {res.status(400).json({code:'INVALID_INPUT',message:'輸入格式不正確',issues:error.issues});return;}
  if(error instanceof HttpError){res.status(error.status).json({code:error.code,message:error.message,...error.details});return;}
  if((error as {code?:string}).code==='23505'){res.status(409).json({code:'CONFLICT',message:'資料已存在'});return;}
  if((error as {type?:string}).type==='entity.too.large'){res.status(413).json({code:'TOO_LARGE',message:'內容超過限制'});return;}
  console.error('Request failed:', error instanceof Error?error.name:'unknown');
  res.status(500).json({code:'INTERNAL_ERROR',message:'操作未完成，請稍後重試'});
 });
 const web=fileURLToPath(new URL('../../web/dist/',import.meta.url));
 app.use(express.static(web));app.get('/{*path}',(_req,res)=>res.sendFile(path.join(web,'index.html')));
 return app;
}
