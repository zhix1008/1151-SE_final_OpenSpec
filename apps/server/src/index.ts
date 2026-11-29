import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { Server } from 'socket.io';
import { createPool,transaction } from './db.js';
import { syncTeacherPassword } from './teacher-accounts.js';
import { createApp } from './app.js';
import { installSocketAuth } from './auth.js';
import { acquireInstanceLock,startOutbox } from './classroom/realtime.js';
const pool=createPool();
const lock=await acquireInstanceLock(pool);
await transaction(pool,client=>syncTeacherPassword(client));
let io:Server;
const app=createApp(pool,id=>io?.in('credential:'+id).disconnectSockets(true));
await app.locals.engine.ready;await app.locals.engine.interruptOpenRounds();
const {TLS_CERT_FILE,TLS_KEY_FILE}=process.env;
if(Boolean(TLS_CERT_FILE)!==Boolean(TLS_KEY_FILE))throw new Error('請同時設定 TLS_CERT_FILE 與 TLS_KEY_FILE');
const server=TLS_CERT_FILE&&TLS_KEY_FILE
 ?createHttpsServer({cert:await readFile(TLS_CERT_FILE),key:await readFile(TLS_KEY_FILE)},app)
 :createServer(app);
io=new Server(server);installSocketAuth(io,pool);
const stopOutbox=startOutbox(io,pool);
server.listen(Number(process.env.PORT??3000),process.env.BIND_HOST??'127.0.0.1',()=>console.log('教室服務已啟動，連接埠 '+(process.env.PORT??3000)));
async function shutdown(){await stopOutbox();io.close();server.close();lock.release(true);await pool.end();}
lock.on('error',()=>{console.error('命令處理鎖已失效，停止服務');void shutdown();});
process.on('SIGINT',()=>void shutdown());process.on('SIGTERM',()=>void shutdown());
