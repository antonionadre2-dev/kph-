import {isIP} from 'node:net';
/** Only the deployed Vercel runtime may trust its overwritten proxy header. */
export function accountClientIp(req:{get(name:string):string|undefined;socket?:{remoteAddress?:string}},env:NodeJS.ProcessEnv=process.env):string {
 if(env.VERCEL==='1'){
  const platform=req.get('x-real-ip')?.trim();
  if(platform&&isIP(platform))return platform;
 }
 return req.socket?.remoteAddress||'unknown';
}
