const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const WebSocket = require('ws');

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.NABR_API_KEY;
const ACCESS_CODE = process.env.APP_ACCESS_CODE;
const APP_DIR = path.join(__dirname, 'Jemal_Quran');
const mime = {'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server = http.createServer((req,res)=>{
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
  const file = path.resolve(APP_DIR, '.' + pathname);
  if (!file.startsWith(APP_DIR + path.sep) && file !== path.join(APP_DIR,'index.html')) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file,(err,data)=>{
    if(err){res.writeHead(err.code==='ENOENT'?404:500,{'Content-Type':'text/plain'});return res.end('Not found');}
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':path.extname(file)==='.html'?'no-cache':'public, max-age=3600'});res.end(data);
  });
});
const wss = new WebSocket.Server({noServer:true, maxPayload:1024*1024});
server.on('upgrade',(req,socket,head)=>{
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if(u.pathname !== '/nabr'){socket.destroy();return;}
  if(!API_KEY || !ACCESS_CODE){socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\nNabr server is not configured');socket.destroy();return;}
  if(u.searchParams.get('access_code') !== ACCESS_CODE){socket.write('HTTP/1.1 401 Unauthorized\r\n\r\nInvalid access code');socket.destroy();return;}
  wss.handleUpgrade(req,socket,head,client=>wss.emit('connection',client,u));
});
wss.on('connection',(client,u)=>{
  const upstreamUrl = new URL('wss://api.qurani.ai/v2');
  upstreamUrl.searchParams.set('api_key',API_KEY);
  upstreamUrl.searchParams.set('lang',['ar','en','es','tr','id','ur'].includes(u.searchParams.get('lang'))?u.searchParams.get('lang'):'en');
  upstreamUrl.searchParams.set('audio_format','wav');
  const upstream = new WebSocket(upstreamUrl.toString(),{maxPayload:1024*1024});
  const queue=[];
  client.on('message',(data,isBinary)=>{if(upstream.readyState===WebSocket.OPEN)upstream.send(data,{binary:isBinary});else if(upstream.readyState===WebSocket.CONNECTING)queue.push([data,isBinary]);});
  upstream.on('open',()=>{while(queue.length&&client.readyState===WebSocket.OPEN) {const [d,b]=queue.shift();upstream.send(d,{binary:b});}});
  upstream.on('message',(data,isBinary)=>{if(client.readyState===WebSocket.OPEN)client.send(data,{binary:isBinary});});
  const closeBoth=()=>{try{if(client.readyState===WebSocket.OPEN||client.readyState===WebSocket.CONNECTING)client.close();}catch(e){}try{if(upstream.readyState===WebSocket.OPEN||upstream.readyState===WebSocket.CONNECTING)upstream.close();}catch(e){}};
  client.on('close',closeBoth);upstream.on('close',closeBoth);
  client.on('error',closeBoth);upstream.on('error',closeBoth);
});
server.listen(PORT,'0.0.0.0',()=>console.log(`Jemal Quran listening on ${PORT}`));
