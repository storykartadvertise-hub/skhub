'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {randomBytes}=require('node:crypto');
const {Problem,check,authorize,zoho}=require('./zoho');
const publicOrigin='https://storykartadvertise-hub.github.io';
const host='127.0.0.1';
const nonce=()=>randomBytes(32).toString('hex');
const assets=['reports.html','reports.css','reports.js','zoho-ui.js','report-master.js','storykart-report.js','report-pdf.js','vendor/pdf-lib.js'];
const ttl=8*3600*1000;
async function body(req) {
  let result='';
  req.setEncoding('utf8');
  for await(const chunk of req) {result+=chunk; check(result.length<=8192,'Request too large.',413);}
  return result;
}
function server(request=fetch) {
  const sessions=new Map(), grants=new Map();
  function prune() {
    const now=Date.now();
    for(const entries of [sessions,grants]) for(const [key,val] of entries) if(val.until<=now) entries.delete(key);
  }
  const sweep=setInterval(prune,60000); sweep.unref();
  const app=http.createServer(async(req,res)=>{
    const local=host+':'+app.address().port;
    const home='http://'+local, redirect=home+'/oauth/callback';
    const cookieName='skZoho';
    const session=req.headers.cookie?.split('; ').find(s=>s.startsWith(cookieName+'='))?.split('=')[1];
    const origin=req.headers.origin;
    const send=(value,type='application/json',status=200)=>{
      res.writeHead(status,{'Content-Type':type});
      res.end(type==='application/json'?JSON.stringify(value):value);
    };
    const html=(content,status=200)=>send('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect Zoho · SK Hub</title><link rel="stylesheet" href="/reports.css"><main class="setup"><section>'+content+'</section></main></html>','text/html; charset=utf-8',status);
    const go=url=>{res.writeHead(303,{Location:url});res.end();};
    const setCookie=key=>res.setHeader('Set-Cookie',cookieName+'='+key+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src data: blob:; frame-src blob:; object-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'");
    try {
      check(req.headers.host===local,'Use the local SK Hub URL.',403);
      const url=new URL(req.url,home);
      const route=url.pathname;
      prune();
      if (route==='/api/zoho') {
        check(origin===home || origin===publicOrigin,'Origin not allowed.',403);
        if (origin===publicOrigin) {
          res.setHeader('Access-Control-Allow-Origin',publicOrigin);
          res.setHeader('Vary','Origin');
          res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
          res.setHeader('Access-Control-Allow-Methods','POST');
          res.setHeader('Access-Control-Allow-Private-Network','true');
        }
        if(req.method==='OPTIONS') {res.writeHead(204);return res.end();}
        check(req.method==='POST' && req.headers['content-type']?.startsWith('application/json'));
        const {action,customer,month,invoice,code}=JSON.parse(await body(req));
        if(action==='pair') {
          check(origin===publicOrigin && typeof code==='string' && /^[A-F0-9]{16}$/.test(code));
          const s=[...sessions.values()].find(item=>item.pair===code && item.pairUntil>Date.now());
          check(s,'Pairing code expired. Open the connector for another code.',401);
          delete s.pair;
          s.bearer=nonce();
          return send({key:s.bearer});
        }
        const bearer=req.headers.authorization;
        const entry=origin===home?sessions.get(session):[...sessions.values()].find(s=>s.bearer && bearer==='Bearer '+s.bearer);
        check(entry,'Connect your Zoho account again.',401);
        const api=entry.api;
        if(action==='disconnect') {
          sessions.delete(entry.session);
          if(origin===home) setCookie('');
          return send({ok:true});
        }
        if(action==='clients') return send(await api.clients());
        if(action==='invoices') return send(await api.invoices(customer,month));
        if(action==='pdf') return send(await api.pdf(customer,month,invoice),'application/pdf');
        throw new Problem('Unknown request.');
      }
      if(route==='/pair' && req.method==='POST') {
        const entry=sessions.get(session);
        check(origin===home && entry,'Open setup on this computer.',403);
        entry.pair=randomBytes(8).toString('hex').toUpperCase();
        entry.pairUntil=Date.now()+120000;
        return html('<h1>Pair SK Hub</h1><p>Enter this one-time code only on storykartadvertise-hub.github.io/skhub/reports.html. It expires in 2 minutes. Do not share it.</p><h2 class="paircode">'+entry.pair+'</h2><a class="link" href="/">Back to connector</a>');
      }
      if(route==='/connect' && req.method==='POST') {
        check(origin===home,'Open setup on this computer.',403);
        const fields=new URLSearchParams(await body(req));
        const config=Object.fromEntries(['org','client_id','client_secret','region'].map(k=>[k,fields.get(k)?.trim()]));
        const state=nonce(), browser=nonce();
        const auth=authorize(config,redirect,state);
        grants.set(state,{browser,config,until:Date.now()+600000});
        if(session) sessions.delete(session);
        setCookie(browser);
        return go(auth);
      }
      check(req.method==='GET','Method not allowed.',405);
      if(route==='/oauth/callback') {
        res.setHeader('Referrer-Policy','no-referrer');
        const state=url.searchParams.get('state'), code=url.searchParams.get('code');
        const grant=grants.get(state);
        check(grant && grant.browser===session,'Authorization expired. Restart setup.',403);
        grants.delete(state);
        check(code,'Zoho access was declined. Restart setup to try again.');
        const api=zoho(grant.config,request);
        await api.login(code,redirect);
        const key=nonce();
        sessions.set(key,{session:key,api,until:Date.now()+ttl}); setCookie(key);
        return go('/');
      }
      if(route==='/') {
        if(!sessions.has(session)) return html(fs.readFileSync(path.join(__dirname,'setup.txt'),'utf8'));
        return html('<h1>Zoho connected</h1><p>Continue here to choose a client and reporting month.</p><a class="primary launch" href="/reports.html">Open connected SK Hub</a><form method="post" action="/pair"><button>Get a code for the live SK Hub tab</button></form><p class="hint">The connection lasts up to 8 hours. Stop the connector to end all sessions.</p>');
      }
      if(route==='/index.html') return go(publicOrigin+'/skhub/');
      check(assets.includes(route.slice(1)),'Not found.',404);
      const mime=route.endsWith('.html')?'text/html':route.endsWith('.js')?'text/javascript':'text/css';
      return send(fs.readFileSync(path.join(__dirname,'..',route.slice(1))),mime+'; charset=utf-8');
    } catch(error) {
      const {message,status}=error instanceof Problem?error:new Problem('Could not contact Zoho. Check the connection and try again.',502);
      if(req.url.startsWith('/api/')) return send({error:message},'application/json',status);
      return html('<h1>Connection issue</h1><p>'+message+'</p><a class="launch primary" href="/">Return to setup</a>',status);
    }
  });
  app.on('close',()=>clearInterval(sweep));
  return app;
}
if(require.main===module) {
  const app=server();
  app.on('error',()=>{console.error('Cannot start the connector. Close any previous instance and try again.');process.exitCode=1;});
  app.listen(47831,host,()=>{
    console.log('SK Hub connector running at http://127.0.0.1:47831/ — leave this window open. Press Ctrl+C to stop.');
    if(process.platform==='win32') require('node:child_process').spawn('explorer.exe',['http://127.0.0.1:47831/'],{stdio:'ignore'}).on('error',()=>{});
  });
}
module.exports={server};
