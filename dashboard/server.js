'use strict';

const http = require('http');
const crypto = require('crypto');
const querystring = require('querystring');
const database = require('../lib/database');
const runtime = require('../lib/runtime');
const catalog = require('../lib/commandCatalog');
const commandManager = require('../lib/commandManager');
const aiService = require('../lib/aiService');
const apiHealth = require('../lib/apiHealth');
const settings = require('../settings');
const sessionManager = require('../lib/sessionManager');

const sessions = new Map();
const loginAttempts = new Map();
let server = null;

const API_SERVICES = [
  ['Open-Meteo', null, 'Météo et qualité de l’air'], ['Banque mondiale', null, 'Pays'],
  ['AniList', null, 'Anime et manga'], ['NASA', 'NASA_API_KEY', 'APOD'],
  ['Gemini', 'GEMINI_API_KEY', 'Intelligence artificielle'], ['OpenRouter', 'OPENROUTER_API_KEY', 'Intelligence artificielle'],
  ['Pollinations', 'POLLINATIONS_API_KEY', 'Texte et images'], ['remove.bg', 'REMOVE_BG_API_KEY', 'Suppression de fond'],
  ['NewsAPI', 'NEWS_API_KEY', 'Actualités'], ['Giphy', 'GIPHY_API_KEY', 'GIF'],
  ['Tenor', 'TENOR_API_KEY', 'Emoji Kitchen'], ['Telegram', 'TELEGRAM_BOT_TOKEN', 'Packs de stickers'],
  ['Fournisseur média', 'MEDIA_DOWNLOADER_API_URL', 'Instagram et repli TikTok'], ['YouTube Data', 'YOUTUBE_API_KEY', 'Recherche officielle optionnelle'],
  ['Microlink', 'MICROLINK_API_KEY', 'Captures (clé optionnelle)'], ['GitHub', 'GITHUB_TOKEN', 'Quota supérieur'],
];

function securityHeaders(contentType = 'text/html; charset=utf-8') {
  return {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
  };
}

function send(res, status, body, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(status, { ...securityHeaders(type), ...extra });
  res.end(body);
}
function json(res, status, data) { send(res, status, JSON.stringify(data), 'application/json; charset=utf-8'); }
function redirect(res, location, cookie) { send(res, 303, '', 'text/plain; charset=utf-8', { Location: location, ...(cookie ? { 'Set-Cookie': cookie } : {}) }); }

function cookieMap(req) {
  return Object.fromEntries(String(req.headers.cookie || '').split(';').map(item => item.trim().split(/=(.*)/s).slice(0,2)).filter(x => x[0]).map(([k,v]) => [k, decodeURIComponent(v || '')]));
}
function clientIp(req) { return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(); }
function secureCookie() { return process.env.DASHBOARD_SECURE_COOKIE === 'true' || String(process.env.DASHBOARD_PUBLIC_URL || '').startsWith('https://'); }
function sessionCookie(token, maxAge = 43200) { return `franck_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secureCookie() ? '; Secure' : ''}`; }

function currentSession(req) {
  const token = cookieMap(req).franck_session;
  const item = token && sessions.get(token);
  if (!item || item.expiresAt < Date.now()) { if (token) sessions.delete(token); return null; }
  item.expiresAt = Date.now() + 12 * 3600000;
  return item;
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a)); const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function readBody(req, max = 65536) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; if (body.length > max) reject(new Error('Requête trop volumineuse')); });
    req.on('end', () => {
      try {
        if ((req.headers['content-type'] || '').includes('application/json')) resolve(JSON.parse(body || '{}'));
        else resolve(querystring.parse(body));
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
  });
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>'"]/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;' })[char]);
}

const LOGO = `<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="14" fill="#6d5dfc"/><path d="M15 15h18v14a9 9 0 0 1-9 9h-1l-7 5 2-7a9 9 0 0 1-3-7V15Z" fill="white"/><circle cx="20" cy="25" r="2" fill="#6d5dfc"/><circle cx="28" cy="25" r="2" fill="#6d5dfc"/></svg>`;

function loginPage(error = '') {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connexion — franck-bot</title><link rel="stylesheet" href="/styles.css"></head><body class="login-body"><main class="login-card"><div class="brand brand-login">${LOGO}<div><strong>franck-bot</strong><span>Centre de contrôle</span></div></div><div class="login-copy"><p class="eyebrow">ESPACE PROPRIÉTAIRE</p><h1>Heureux de vous revoir, Franck.</h1><p>Connectez-vous pour surveiller le bot, les commandes et les services.</p></div>${error ? `<div class="alert">${escapeHtml(error)}</div>` : ''}<form method="post" action="/login" class="login-form"><label>Nom d’utilisateur<input name="username" autocomplete="username" value="${escapeHtml(process.env.DASHBOARD_USERNAME || 'Franck')}" required></label><label>Mot de passe<input name="password" type="password" autocomplete="current-password" required autofocus></label><button class="primary" type="submit">Se connecter <span>→</span></button></form><p class="login-note">Accès chiffré par session · Identifiants stockés dans .env</p></main><aside class="login-art"><div class="orb orb-a"></div><div class="orb orb-b"></div><div class="preview-card"><span class="live-dot"></span><small>ÉTAT DU SERVICE</small><strong>Supervision en temps réel</strong><div class="mini-chart"><i style="height:35%"></i><i style="height:55%"></i><i style="height:43%"></i><i style="height:78%"></i><i style="height:62%"></i><i style="height:88%"></i></div></div></aside></body></html>`;
}

function appPage(session) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="csrf-token" content="${session.csrf}"><title>Dashboard — franck-bot</title><link rel="stylesheet" href="/styles.css"></head><body><div class="shell"><aside class="sidebar"><div class="brand">${LOGO}<div><strong>franck-bot</strong><span>Agent WhatsApp</span></div></div><nav><button class="nav active" data-view="overview"><span>⌂</span>Vue d’ensemble</button><button class="nav" data-view="sessions"><span>⑂</span>Sessions</button><button class="nav" data-view="commands"><span>⌘</span>Commandes</button><button class="nav" data-view="moderation"><span>◇</span>Modération</button><button class="nav" data-view="activity"><span>◷</span>Activité</button><button class="nav" data-view="settings"><span>⚙</span>Paramètres</button></nav><div class="sidebar-foot"><div class="owner-avatar">F</div><div><strong>Franck</strong><span>Propriétaire</span></div><form method="post" action="/logout"><input type="hidden" name="csrf" value="${session.csrf}"><button title="Déconnexion">↗</button></form></div></aside><main class="main"><header><div><p class="eyebrow">CENTRE DE CONTRÔLE</p><h1 id="page-title">Vue d’ensemble</h1></div><div class="header-actions"><span id="last-refresh">Actualisation…</span><button id="refresh" class="icon-btn" title="Actualiser">↻</button><div class="status-pill"><i id="status-dot"></i><span id="connection-label">Chargement</span></div></div></header><section id="content" aria-live="polite"><div class="loader"><i></i><p>Chargement des données…</p></div></section></main></div><div id="toast" role="status"></div><script src="/app.js"></script></body></html>`;
}

const CSS = `
:root{--bg:#f4f5fa;--panel:#fff;--ink:#171724;--muted:#77778b;--line:#e7e7ef;--primary:#6d5dfc;--primary2:#8d80ff;--green:#22a875;--amber:#e89b26;--red:#e2545e;--nav:#171725;--shadow:0 18px 50px rgba(35,32,70,.08)}*{box-sizing:border-box}html,body{margin:0;min-height:100%;font-family:Inter,ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg)}button,input,select{font:inherit}.shell{min-height:100vh;display:grid;grid-template-columns:252px 1fr}.sidebar{position:sticky;top:0;height:100vh;background:var(--nav);color:#fff;padding:28px 18px 18px;display:flex;flex-direction:column}.brand{display:flex;align-items:center;gap:12px;padding:0 10px 28px}.brand svg{width:40px;height:40px;flex:none}.brand div{display:flex;flex-direction:column}.brand strong{font-size:16px;letter-spacing:-.2px}.brand span{font-size:11px;color:#9b9bac;margin-top:3px}.sidebar nav{display:grid;gap:7px}.nav{border:0;background:transparent;color:#aaaabd;padding:12px 14px;border-radius:11px;text-align:left;cursor:pointer;display:flex;gap:12px;align-items:center;font-size:13px;font-weight:600}.nav span{width:18px;text-align:center;font-size:17px}.nav:hover{background:#232334;color:#fff}.nav.active{background:linear-gradient(135deg,#6d5dfc,#7d6cfb);color:#fff;box-shadow:0 8px 22px rgba(109,93,252,.27)}.sidebar-foot{margin-top:auto;border-top:1px solid #30303e;padding:18px 8px 4px;display:flex;align-items:center;gap:10px}.owner-avatar{width:34px;height:34px;border-radius:10px;background:#313143;display:grid;place-items:center;font-weight:800}.sidebar-foot>div:nth-child(2){display:flex;flex-direction:column;min-width:0;flex:1}.sidebar-foot strong{font-size:12px}.sidebar-foot span{font-size:10px;color:#858599;margin-top:2px}.sidebar-foot form button{border:0;color:#8e8ea1;background:transparent;font-size:18px;cursor:pointer}.main{padding:34px 42px 60px;min-width:0}.main header{display:flex;align-items:center;justify-content:space-between;margin-bottom:28px}.eyebrow{font-size:10px;letter-spacing:1.8px;font-weight:800;color:var(--primary);margin:0 0 7px}.main h1{font-size:27px;letter-spacing:-.8px;margin:0}.header-actions{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:11px}.icon-btn{border:1px solid var(--line);background:var(--panel);width:34px;height:34px;border-radius:10px;cursor:pointer;font-size:18px}.status-pill{height:34px;padding:0 13px;border:1px solid var(--line);background:#fff;border-radius:999px;display:flex;align-items:center;gap:7px;color:var(--ink);font-weight:700}.status-pill i,.live-dot{width:7px;height:7px;border-radius:50%;background:var(--amber);box-shadow:0 0 0 4px rgba(232,155,38,.12)}.status-pill i.online,.live-dot{background:var(--green);box-shadow:0 0 0 4px rgba(34,168,117,.12)}.cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-bottom:18px}.card,.panel{background:var(--panel);border:1px solid rgba(227,227,236,.9);border-radius:16px;box-shadow:0 6px 24px rgba(43,39,78,.035)}.card{padding:20px}.card-head{display:flex;justify-content:space-between;align-items:center;color:var(--muted);font-size:11px;font-weight:700}.metric-icon{width:31px;height:31px;border-radius:9px;background:#f0eeff;color:var(--primary);display:grid;place-items:center;font-size:15px}.card strong{display:block;font-size:27px;letter-spacing:-1px;margin:15px 0 5px}.card small{color:var(--muted);font-size:10px}.grid-2{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(280px,.8fr);gap:18px}.panel{padding:22px;min-width:0}.panel-title{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:18px}.panel-title h2{font-size:14px;margin:0}.panel-title p{font-size:10px;color:var(--muted);margin:5px 0 0}.panel-title .badge{font-size:9px}.bars{height:190px;display:flex;gap:12px;align-items:flex-end;padding-top:15px;border-bottom:1px solid var(--line)}.bar-wrap{height:100%;flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:7px;min-width:0}.bar{width:min(32px,70%);min-height:4px;border-radius:7px 7px 2px 2px;background:linear-gradient(180deg,var(--primary2),var(--primary));position:relative}.bar:hover:after{content:attr(data-value);position:absolute;top:-25px;left:50%;transform:translateX(-50%);background:#171725;color:white;padding:4px 6px;border-radius:5px;font-size:9px}.bar-wrap span{font-size:9px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.service-list{display:grid;gap:10px}.service{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #f0f0f5}.service:last-child{border:0}.service-icon{width:30px;height:30px;border-radius:9px;background:#f5f5fa;display:grid;place-items:center;color:var(--primary);font-weight:800}.service div{display:flex;flex-direction:column;flex:1}.service strong{font-size:11px}.service span{font-size:9px;color:var(--muted);margin-top:3px}.badge{display:inline-flex;align-items:center;border-radius:999px;padding:5px 8px;font-size:9px;font-weight:800;background:#eaf8f2;color:var(--green)}.badge.off{background:#fff2f3;color:var(--red)}.badge.warn{background:#fff7e8;color:var(--amber)}.toolbar{display:flex;gap:10px;margin-bottom:16px}.search{flex:1;position:relative}.search input,.field input,.field select{width:100%;height:40px;border:1px solid var(--line);border-radius:10px;background:#fff;padding:0 12px;outline:none}.search input:focus,.field input:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(109,93,252,.1)}.table-wrap{overflow:auto;border:1px solid var(--line);border-radius:13px;background:#fff}table{width:100%;border-collapse:collapse;min-width:680px}th,td{padding:12px 14px;text-align:left;border-bottom:1px solid #eeeef4;font-size:11px}th{font-size:9px;letter-spacing:.6px;color:var(--muted);background:#fafafe}tr:last-child td{border-bottom:0}.cmd{font-weight:800;color:var(--primary)}.toggle{width:36px;height:20px;border:0;border-radius:20px;background:#d5d5df;padding:2px;cursor:pointer}.toggle:before{content:"";display:block;width:16px;height:16px;border-radius:50%;background:white;transition:.2s}.toggle.on{background:var(--green)}.toggle.on:before{transform:translateX(16px)}.event-list{display:grid}.event{display:grid;grid-template-columns:32px 1fr auto;gap:11px;padding:12px 0;border-bottom:1px solid var(--line);align-items:center}.event-icon{width:30px;height:30px;border-radius:9px;background:#f2f0ff;display:grid;place-items:center;color:var(--primary)}.event strong{font-size:11px}.event p{font-size:10px;color:var(--muted);margin:3px 0 0}.event time{font-size:9px;color:var(--muted)}.settings-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.field{display:grid;gap:7px}.field label{font-size:10px;font-weight:800}.primary,.secondary,.danger{height:40px;border:0;border-radius:10px;padding:0 16px;font-weight:800;font-size:11px;cursor:pointer}.primary{background:linear-gradient(135deg,var(--primary),#8271ff);color:#fff}.secondary{background:#efeff6;color:var(--ink)}.danger{background:#fff0f1;color:var(--red)}.empty{padding:60px 20px;text-align:center;color:var(--muted)}.loader{height:260px;display:grid;place-items:center;align-content:center;gap:12px;color:var(--muted);font-size:11px}.loader i{width:26px;height:26px;border:3px solid #e4e2ff;border-top-color:var(--primary);border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}#toast{position:fixed;right:24px;bottom:24px;background:#171725;color:#fff;padding:12px 16px;border-radius:10px;box-shadow:var(--shadow);font-size:11px;transform:translateY(80px);opacity:0;transition:.25s;z-index:20}#toast.show{transform:none;opacity:1}.login-body{display:grid;grid-template-columns:minmax(420px,45%) 1fr;min-height:100vh;background:#fff}.login-card{width:min(430px,80%);margin:auto}.brand-login{padding:0 0 70px}.brand-login span{color:var(--muted)}.login-copy h1{font-size:35px;line-height:1.1;letter-spacing:-1.5px;margin:0 0 16px}.login-copy>p:last-child{color:var(--muted);font-size:13px;line-height:1.6}.login-form{display:grid;gap:16px;margin-top:28px}.login-form label{display:grid;gap:7px;font-size:11px;font-weight:800}.login-form input{height:46px;border:1px solid var(--line);border-radius:11px;padding:0 13px;outline:none}.login-form input:focus{border-color:var(--primary);box-shadow:0 0 0 3px rgba(109,93,252,.1)}.login-form .primary{height:47px;display:flex;justify-content:space-between;align-items:center}.login-note{font-size:9px;color:#aaaabb;text-align:center;margin-top:18px}.alert{background:#fff0f1;color:#b83f48;padding:10px 12px;border-radius:9px;font-size:11px;margin-top:18px}.login-art{position:relative;overflow:hidden;background:linear-gradient(145deg,#171725,#282744);display:grid;place-items:center}.orb{position:absolute;border-radius:50%;filter:blur(2px)}.orb-a{width:360px;height:360px;background:rgba(109,93,252,.35);top:-100px;right:-80px}.orb-b{width:300px;height:300px;background:rgba(47,190,144,.18);bottom:-100px;left:-70px}.preview-card{width:330px;height:230px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.15);backdrop-filter:blur(18px);border-radius:22px;color:#fff;padding:28px;box-shadow:0 30px 70px rgba(0,0,0,.25);z-index:1}.preview-card small{font-size:9px;letter-spacing:1.5px;color:#a9a8ba;margin-left:10px}.preview-card strong{display:block;font-size:20px;margin-top:28px}.mini-chart{height:90px;display:flex;align-items:flex-end;gap:10px;margin-top:20px}.mini-chart i{flex:1;background:linear-gradient(#8d80ff,#6d5dfc);border-radius:5px 5px 1px 1px}@media(max-width:1050px){.cards{grid-template-columns:repeat(2,1fr)}.grid-2{grid-template-columns:1fr}.main{padding:28px}.login-art{display:none}.login-body{grid-template-columns:1fr}}@media(max-width:720px){.shell{display:block}.sidebar{position:static;height:auto;padding:14px}.sidebar .brand{padding-bottom:12px}.sidebar nav{display:flex;overflow:auto}.nav{white-space:nowrap}.sidebar-foot{display:none}.main{padding:22px 14px}.main header{align-items:flex-start}.header-actions>span:first-child{display:none}.cards{grid-template-columns:1fr 1fr;gap:10px}.card{padding:15px}.card strong{font-size:22px}.settings-grid{grid-template-columns:1fr}.login-card{width:88%;padding:30px 0}.brand-login{padding-bottom:45px}}`;

const APP_JS = `
const state={view:'overview',overview:null,commands:[],sessions:null};const csrf=document.querySelector('meta[name="csrf-token"]')?.content||'';const content=document.getElementById('content');const titles={overview:'Vue d’ensemble',sessions:'Sessions',commands:'Commandes',moderation:'Modération',activity:'Activité',settings:'Paramètres'};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const fmt=n=>new Intl.NumberFormat('fr-FR').format(n||0);const bytes=n=>{const u=['o','Ko','Mo','Go'];let i=0,v=Number(n)||0;while(v>=1024&&i<3){v/=1024;i++}return v.toFixed(i?1:0)+' '+u[i]};const ago=v=>v?new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short'}).format(new Date(v)):'—';
async function api(url,options={}){const r=await fetch(url,{...options,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,...(options.headers||{})}});if(r.status===401){location='/login';throw Error('Session expirée')}const d=await r.json();if(!r.ok)throw Error(d.error||'Erreur');return d}function toast(msg){const e=document.getElementById('toast');e.textContent=msg;e.classList.add('show');setTimeout(()=>e.classList.remove('show'),2500)}
function metric(label,value,sub,icon){return '<article class="card"><div class="card-head"><span>'+label+'</span><i class="metric-icon">'+icon+'</i></div><strong>'+value+'</strong><small>'+sub+'</small></article>'}
function overview(o){const r=o.runtime,c=o.counts,top=o.topCommands||[],max=Math.max(1,...top.map(x=>x.total_count));return '<div class="cards">'+metric('CONNEXION',r.connection==='open'?'En ligne':'Hors ligne','Depuis '+Math.floor(r.uptimeSeconds/60)+' minutes','◉')+metric('COMMANDES',fmt(r.commandsProcessed),fmt(c.commandEvents)+' événements stockés','⌘')+metric('MÉMOIRE',bytes(r.memory.rss),bytes(r.memory.heapUsed)+' heap','◫')+metric('ERREURS',fmt(c.errors),fmt(r.commandErrors)+' depuis le démarrage','!')+'</div><div class="grid-2"><article class="panel"><div class="panel-title"><div><h2>Commandes les plus utilisées</h2><p>Volume cumulé dans SQLite</p></div><span class="badge">TEMPS RÉEL</span></div><div class="bars">'+(top.length?top.slice(0,8).map(x=>'<div class="bar-wrap"><i class="bar" data-value="'+x.total_count+'" style="height:'+Math.max(5,Math.round(x.total_count/max*100))+'%"></i><span>.'+esc(x.command)+'</span></div>').join(''):'<div class="empty">Aucune utilisation enregistrée</div>')+'</div></article><article class="panel"><div class="panel-title"><div><h2>Services API</h2><p>Configuration des fournisseurs</p></div></div><div class="service-list">'+o.apiServices.slice(0,7).map((x,i)=>{const h=(o.apiHealth||[]).find(v=>v.name===x.name),up=!h||h.status==='up';return '<div class="service"><i class="service-icon">'+String(i+1).padStart(2,'0')+'</i><div><strong>'+esc(x.name)+'</strong><span>'+esc(x.purpose)+(h&&h.latencyMs?' · '+h.latencyMs+' ms':'')+'</span></div><b class="badge '+(x.status==='active'&&up?'':'warn')+'">'+(h?h.status==='up'?'EN LIGNE':h.status==='pending'?'TEST…':'ERREUR':x.status==='active'?'ACTIF':'OPTIONNEL')+'</b></div>'}).join('')+'</div></article></div>'}
function commandsView(list){return '<div class="toolbar"><div class="search"><input id="cmd-search" placeholder="Rechercher parmi '+list.length+' commandes…"></div><select id="cmd-filter" class="secondary"><option value="">Toutes les catégories</option>'+[...new Set(list.map(x=>x.category))].map(x=>'<option>'+esc(x)+'</option>').join('')+'</select></div><div class="table-wrap"><table><thead><tr><th>COMMANDE</th><th>CATÉGORIE</th><th>DESCRIPTION</th><th>UTILISATIONS</th><th>ÉTAT</th></tr></thead><tbody id="cmd-body">'+commandRows(list)+'</tbody></table></div>'}function commandRows(list){return list.map(x=>'<tr data-search="'+esc((x.name+' '+x.category+' '+x.description).toLowerCase())+'" data-category="'+esc(x.category)+'"><td class="cmd">.'+esc(x.name)+'</td><td>'+esc(x.category)+'</td><td>'+esc(x.description)+'</td><td>'+fmt(x.stats?.total_count)+'</td><td><button class="toggle '+(x.enabled?'on':'')+'" data-command="'+esc(x.name)+'" data-enabled="'+x.enabled+'" aria-label="Basculer"></button></td></tr>').join('')}
function activity(o){const events=o.events||[];return '<div class="grid-2"><article class="panel"><div class="panel-title"><div><h2>Activité récente</h2><p>Dernières commandes exécutées</p></div></div><div class="event-list">'+(events.map(e=>'<div class="event"><i class="event-icon">'+(e.success?'✓':'!')+'</i><div><strong>.'+esc(e.command)+'</strong><p>'+esc((e.user_id||'').split('@')[0])+' · '+e.duration_ms+' ms</p></div><time>'+ago(e.created_at)+'</time></div>').join('')||'<div class="empty">Aucune activité</div>')+'</div></article><article class="panel"><div class="panel-title"><div><h2>Erreurs récentes</h2><p>Diagnostics enregistrés</p></div><button id="clear-errors" class="danger">Effacer</button></div><div class="event-list">'+((o.errors||[]).map(e=>'<div class="event"><i class="event-icon">!</i><div><strong>'+esc(e.scope)+'</strong><p>'+esc(e.message)+'</p></div><time>'+ago(e.created_at)+'</time></div>').join('')||'<div class="empty">Aucune erreur 🎉</div>')+'</div></article></div>'}
function moderation(o){const banned=o.banned||[],warnings=o.warnings||[];return '<div class="cards">'+metric('UTILISATEURS BANNIS',fmt(o.counts.bannedUsers),'Accès au bot bloqué','⊘')+metric('GROUPES CONFIGURÉS',fmt(o.counts.groups),'Paramètres persistants','◇')+metric('RAPPELS',fmt(o.counts.pendingReminders),'En attente de livraison','◷')+metric('COMMANDES PERSO',fmt(o.counts.customCommands),'Créées dans les groupes','+')+'</div><div class="grid-2"><article class="panel"><div class="panel-title"><div><h2>Utilisateurs bannis</h2><p>Accès global à franck-bot</p></div></div><div class="table-wrap"><table><thead><tr><th>UTILISATEUR</th><th>RAISON</th><th>DATE</th><th>ACTION</th></tr></thead><tbody>'+(banned.map(x=>'<tr><td>'+esc((x.user_id||'').split('@')[0])+'</td><td>'+esc(x.reason||'—')+'</td><td>'+ago(x.created_at)+'</td><td><button class="secondary unban" data-user="'+esc(x.user_id)+'">Débannir</button></td></tr>').join('')||'<tr><td colspan="4">Aucun utilisateur banni</td></tr>')+'</tbody></table></div></article><article class="panel"><div class="panel-title"><div><h2>Avertissements actifs</h2><p>Compteurs par groupe</p></div></div><div class="event-list">'+(warnings.map(x=>'<div class="event"><i class="event-icon">'+x.count+'</i><div><strong>'+esc((x.user_id||'').split('@')[0])+'</strong><p>'+esc((x.group_id||'').split('@')[0])+' · '+esc(x.last_reason||'Avertissement')+'</p></div><time>'+ago(x.updated_at)+'</time></div>').join('')||'<div class="empty">Aucun avertissement</div>')+'</div></article></div><article class="panel" style="margin-top:18px"><div class="panel-title"><div><h2>Journal de modération</h2><p>Avertissements, exclusions et bannissements</p></div></div><div class="event-list">'+((o.moderation||[]).map(e=>'<div class="event"><i class="event-icon">◇</i><div><strong>'+esc(e.action)+'</strong><p>'+esc(e.details||'')+' '+esc((e.target_id||'').split('@')[0])+'</p></div><time>'+ago(e.created_at)+'</time></div>').join('')||'<div class="empty">Aucune action de modération</div>')+'</div></article>'}
function settingsView(o){const p=o.policy,m=o.managementSettings;return '<article class="panel"><div class="panel-title"><div><h2>Limites et protection</h2><p>Modifications appliquées immédiatement</p></div></div><form id="settings-form" class="settings-grid"><div class="field"><label>Cooldown par défaut (secondes)</label><input name="defaultCooldownSeconds" type="number" min="0" max="300" value="'+p.defaultCooldownSeconds+'"></div><div class="field"><label>Commandes globales / minute</label><input name="globalCommandsPerMinute" type="number" min="10" max="1000" value="'+p.globalCommandsPerMinute+'"></div><div class="field"><label>Limite rafale utilisateur / 10 s</label><input name="userBurstLimit" type="number" min="2" max="50" value="'+p.userBurstLimit+'"></div><div class="field"><label>Quota IA quotidien / utilisateur</label><input name="aiDailyLimit" type="number" min="1" max="1000" value="'+o.aiDailyLimit+'"></div><div class="field"><label>Avertissements avant exclusion</label><input name="warningLimit" type="number" min="2" max="10" value="'+m.warningLimit+'"></div><div class="field"><label>Conservation sauvegardes (jours)</label><input name="backupRetentionDays" type="number" min="1" max="30" value="'+m.backupRetentionDays+'"></div><div class="field"><label>Conservation journaux (jours)</label><input name="logRetentionDays" type="number" min="1" max="30" value="'+m.logRetentionDays+'"></div><div><button class="primary" type="submit">Enregistrer les paramètres</button></div></form></article><article class="panel" style="margin-top:18px"><div class="panel-title"><div><h2>Informations système</h2><p>Aucune donnée secrète n’est affichée</p></div></div><div class="service-list"><div class="service"><i class="service-icon">N</i><div><strong>Node.js</strong><span>'+esc(o.runtime.node)+' · '+esc(o.runtime.platform)+'</span></div></div><div class="service"><i class="service-icon">IA</i><div><strong>Fournisseur actif</strong><span>'+esc(o.ai.active||'non configuré')+'</span></div></div><div class="service"><i class="service-icon">DB</i><div><strong>Base SQLite</strong><span>WAL actif · sauvegarde quotidienne</span></div></div></div></article>'}
function sessionsView(o){const list=o.sessions||[],cap=o.capacity||{running:0,max:300};const rows=list.map(s=>{const badge=s.status==='running'?'<b class="badge">ACTIF</b>':s.status==='pairing'?'<b class="badge warn">PAIRING</b>':'<b class="badge off">ARRÊTÉ</b>';return '<tr><td>+'+esc(s.number)+'</td><td>'+badge+'</td><td>'+(s.pid||'—')+'</td><td>'+ago(s.lastStart)+'</td><td><button class="secondary restart" data-number="'+esc(s.number)+'">Relancer</button> <button class="danger remove" data-number="'+esc(s.number)+'">Supprimer</button></td></tr>'}).join('');return '<div class="cards">'+metric('SESSIONS ACTIVES',fmt(cap.running)+' / '+fmt(cap.max),'Capacité disponible : '+fmt(cap.available),'⑂')+metric('SESSIONS ENREGISTRÉES',fmt(list.length),'Dans data/sessions.json','☰')+'</div><article class="panel"><div class="panel-title"><div><h2>Ajouter une session (couplage)</h2><p>Saisis un numéro international sans « + », le code de couplage est généré dans la console/WhatsApp du bot</p></div></div><form id="pair-form" class="settings-grid"><div class="field"><label>Numéro WhatsApp (ex : 2376XXXXXXX)</label><input name="number" placeholder="2376XXXXXXX" required></div><div><button class="primary" type="submit">Générer le code</button></div></form><p style="font-size:10px;color:var(--muted);margin:10px 0 0">💡 Le couplage s’effectue via la commande WhatsApp <b>.pair &lt;numero&gt;</b> sur le bot principal. Cette page permet de superviser, relancer et supprimer les sessions existantes.</p></article><article class="panel" style="margin-top:18px"><div class="panel-title"><div><h2>Sessions enregistrées</h2><p>Chaque session a son propre dossier et processus</p></div></div><div class="table-wrap"><table><thead><tr><th>NUMÉRO</th><th>ÉTAT</th><th>PID</th><th>DERNIER DÉMARRAGE</th><th>ACTIONS</th></tr></thead><tbody>'+(rows||'<tr><td colspan="5">Aucune session. Utilise .pair <numero> sur WhatsApp.</td></tr>')+'</tbody></table></div></article>'}\nfunction bindSessions(){const pf=document.getElementById('pair-form');if(pf)pf.onsubmit=async e=>{e.preventDefault();toast('Utilise .pair <numero> sur WhatsApp pour générer le code de couplage.')};document.querySelectorAll('.restart').forEach(b=>b.onclick=async()=>{try{await api('/api/sessions/restart',{method:'POST',body:JSON.stringify({number:b.dataset.number})});toast('Session +'+b.dataset.number+' relancée');load()}catch(e){toast(e.message)}});document.querySelectorAll('.remove').forEach(b=>b.onclick=async()=>{if(!confirm('Supprimer la session +'+b.dataset.number+' ? (dossier + processus)'))return;try{await api('/api/sessions/remove',{method:'POST',body:JSON.stringify({number:b.dataset.number})});toast('Session supprimée');load()}catch(e){toast(e.message)}})}\nasync function load(){content.innerHTML='<div class="loader"><i></i><p>Chargement…</p></div>';try{state.overview=await api('/api/overview');document.getElementById('connection-label').textContent=state.overview.runtime.connection==='open'?'WhatsApp connecté':'WhatsApp hors ligne';document.getElementById('status-dot').className=state.overview.runtime.connection==='open'?'online':'';document.getElementById('last-refresh').textContent='Mis à jour '+new Date().toLocaleTimeString('fr-FR');if(state.view==='commands'){state.commands=await api('/api/commands');content.innerHTML=commandsView(state.commands);bindCommands()}else if(state.view==='sessions'){state.sessions=await api('/api/sessions');content.innerHTML=sessionsView(state.sessions);bindSessions()}else if(state.view==='activity')content.innerHTML=activity(state.overview);else if(state.view==='moderation'){content.innerHTML=moderation(state.overview);bindModeration()}else if(state.view==='settings'){content.innerHTML=settingsView(state.overview);bindSettings()}else content.innerHTML=overview(state.overview);bindActions()}catch(e){content.innerHTML='<div class="empty">Erreur : '+esc(e.message)+'</div>'}}
function bindCommands(){const input=document.getElementById('cmd-search'),filter=document.getElementById('cmd-filter');function run(){document.querySelectorAll('#cmd-body tr').forEach(row=>row.hidden=!(row.dataset.search.includes(input.value.toLowerCase())&&(!filter.value||row.dataset.category===filter.value)))}input.oninput=run;filter.onchange=run;document.querySelectorAll('.toggle').forEach(b=>b.onclick=async()=>{try{const enabled=b.dataset.enabled!=='true';await api('/api/commands/toggle',{method:'POST',body:JSON.stringify({command:b.dataset.command,enabled})});b.dataset.enabled=String(enabled);b.classList.toggle('on',enabled);toast('Commande '+(enabled?'activée':'désactivée'))}catch(e){toast(e.message)}})}function bindModeration(){document.querySelectorAll('.unban').forEach(b=>b.onclick=async()=>{if(!confirm('Débannir cet utilisateur ?'))return;try{await api('/api/banned/unban',{method:'POST',body:JSON.stringify({userId:b.dataset.user})});toast('Utilisateur débanni');load()}catch(e){toast(e.message)}})}function bindSettings(){document.getElementById('settings-form').onsubmit=async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));for(const k in data)data[k]=Number(data[k]);try{await api('/api/settings',{method:'POST',body:JSON.stringify(data)});toast('Paramètres enregistrés')}catch(err){toast(err.message)}}}function bindActions(){const b=document.getElementById('clear-errors');if(b)b.onclick=async()=>{await api('/api/errors/clear',{method:'POST',body:'{}'});toast('Erreurs effacées');load()}}
document.querySelectorAll('.nav').forEach(b=>b.onclick=()=>{document.querySelectorAll('.nav').forEach(x=>x.classList.remove('active'));b.classList.add('active');state.view=b.dataset.view;document.getElementById('page-title').textContent=titles[state.view];load()});document.getElementById('refresh').onclick=load;load();setInterval(()=>{if(state.view==='overview')load()},30000);`;

function overviewData() {
  return {
    runtime: runtime.getPublicState(),
    counts: database.getOverviewCounts(),
    topCommands: database.listCommandStats(12),
    events: database.listCommandEvents(30),
    errors: database.listErrors(20),
    moderation: database.listModerationLogs(null, 30),
    banned: database.listBanned(100),
    warnings: database.listAllWarnings(100),
    groups: database.listGroupSettings(200),
    apiServices: API_SERVICES.map(([name,key,purpose]) => ({ name, purpose, status: !key || Boolean(process.env[key]) ? 'active' : 'optional', keyName: key })),
    apiHealth: apiHealth.getStatuses(),
    policy: commandManager.getPolicy(),
    ai: aiService.status(),
    aiDailyLimit: Number(database.getSetting('aiDailyLimit', 30)),
    managementSettings: {
      warningLimit: Number(database.getSetting('warningLimit', 3)),
      backupRetentionDays: Number(database.getSetting('backupRetentionDays', 7)),
      logRetentionDays: Number(database.getSetting('logRetentionDays', 7)),
    },
    sessions: sessionManager.list().map((s) => ({
      number: s.number,
      status: s.running ? 'running' : (s.status || 'stopped'),
      pid: s.pid || null,
      createdAt: s.createdAt || null,
      lastStart: s.lastStart || null,
      active: Boolean(s.active),
    })),
    sessionCapacity: sessionManager.capacity(),
  };
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  if (pathname === '/healthz') return json(res, 200, { ok: true, service: 'franck-bot-dashboard' });
  if (pathname === '/styles.css') return send(res, 200, CSS, 'text/css; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });
  if (pathname === '/app.js') return send(res, 200, APP_JS, 'application/javascript; charset=utf-8', { 'Cache-Control': 'public, max-age=3600' });

  if (pathname === '/login' && req.method === 'GET') return send(res, 200, loginPage());
  if (pathname === '/login' && req.method === 'POST') {
    const ip = clientIp(req); const recent = (loginAttempts.get(ip) || []).filter(ts => ts > Date.now() - 15 * 60000);
    if (recent.length >= 8) return send(res, 429, loginPage('Trop de tentatives. Réessaie dans 15 minutes.'));
    const body = await readBody(req);
    const username = process.env.DASHBOARD_USERNAME || 'Franck';
    if (!safeEqual(body.username, username) || !safeEqual(body.password, process.env.DASHBOARD_PASSWORD || '')) {
      recent.push(Date.now()); loginAttempts.set(ip, recent);
      return send(res, 401, loginPage('Identifiants incorrects.'));
    }
    loginAttempts.delete(ip);
    const token = crypto.randomBytes(32).toString('base64url');
    sessions.set(token, { csrf: crypto.randomBytes(24).toString('base64url'), expiresAt: Date.now() + 12 * 3600000 });
    return redirect(res, '/', sessionCookie(token));
  }

  const session = currentSession(req);
  if (!session) {
    if (pathname.startsWith('/api/')) return json(res, 401, { error: 'Authentification requise' });
    return redirect(res, '/login');
  }
  if (req.method !== 'GET' && pathname !== '/logout' && !safeEqual(req.headers['x-csrf-token'] || '', session.csrf)) return json(res, 403, { error: 'Jeton CSRF invalide' });

  if (pathname === '/logout' && req.method === 'POST') {
    const body = await readBody(req); if (!safeEqual(body.csrf || '', session.csrf)) return send(res, 403, 'Interdit');
    const token = cookieMap(req).franck_session; sessions.delete(token); return redirect(res, '/login', sessionCookie('', 0));
  }
  if (pathname === '/' && req.method === 'GET') return send(res, 200, appPage(session));
  if (pathname === '/api/overview' && req.method === 'GET') return json(res, 200, overviewData());
  if (pathname === '/api/commands' && req.method === 'GET') return json(res, 200, catalog.listCommands({ refresh: true }));
  if (pathname === '/api/commands/toggle' && req.method === 'POST') {
    const body = await readBody(req); const command = String(body.command || '').replace(/^\./, '').toLowerCase();
    if (!command || ['help','menu','health','enablecmd','disablecmd'].includes(command)) return json(res, 400, { error: 'Cette commande est protégée' });
    database.setCommandEnabled(command, Boolean(body.enabled), 'Dashboard');
    return json(res, 200, { ok: true, command, enabled: Boolean(body.enabled) });
  }
  if (pathname === '/api/banned/unban' && req.method === 'POST') {
    const body = await readBody(req); const userId = String(body.userId || '').slice(0, 160);
    if (!userId) return json(res, 400, { error: 'Utilisateur invalide' });
    const removed = database.unbanUser(userId);
    if (removed) database.logModeration({ groupId: 'dashboard', action: 'unban', targetId: userId, actorId: settings.ownerNumber, details: 'Débanni depuis le dashboard.' });
    return json(res, 200, { ok: true, removed });
  }
  if (pathname === '/api/settings' && req.method === 'POST') {
    const body = await readBody(req);
    const rules = { defaultCooldownSeconds:[0,300], globalCommandsPerMinute:[10,1000], userBurstLimit:[2,50], aiDailyLimit:[1,1000], warningLimit:[2,10], backupRetentionDays:[1,30], logRetentionDays:[1,30] };
    for (const [key,[min,max]] of Object.entries(rules)) {
      if (body[key] === undefined) continue;
      const value = Number(body[key]); if (!Number.isFinite(value) || value < min || value > max) return json(res, 400, { error: `Valeur invalide : ${key}` });
      database.setSetting(key, value);
    }
    return json(res, 200, { ok: true });
  }
  if (pathname === '/api/errors/clear' && req.method === 'POST') return json(res, 200, { ok: true, removed: database.clearErrors() });
  if (pathname === '/api/sessions' && req.method === 'GET') {
    return json(res, 200, { sessions: sessionManager.list().map((s) => ({
      number: s.number, status: s.running ? 'running' : (s.status || 'stopped'),
      pid: s.pid || null, active: Boolean(s.active),
      createdAt: s.createdAt || null, lastStart: s.lastStart || null,
    })), capacity: sessionManager.capacity() });
  }
  if (pathname === '/api/sessions/restart' && req.method === 'POST') {
    const body = await readBody(req);
    const number = String(body.number || '').replace(/[^0-9]/g, '');
    if (!number) return json(res, 400, { error: 'Numéro invalide' });
    try {
      sessionManager.stop(number);
      sessionManager.update(number, { active: true });
      const r = sessionManager.spawn(number);
      return json(res, 200, { ok: true, pid: r.pid, already: r.already });
    } catch (e) {
      return json(res, 500, { error: String(e.message || e) });
    }
  }
  if (pathname === '/api/sessions/remove' && req.method === 'POST') {
    const body = await readBody(req);
    const number = String(body.number || '').replace(/[^0-9]/g, '');
    if (!number) return json(res, 400, { error: 'Numéro invalide' });
    sessionManager.remove(number);
    return json(res, 200, { ok: true });
  }
  return pathname.startsWith('/api/') ? json(res, 404, { error: 'Route introuvable' }) : send(res, 404, 'Page introuvable');
}

function startDashboard() {
  if (server) return server;
  if (process.env.DASHBOARD_ENABLED === 'false') return null;
  const password = process.env.DASHBOARD_PASSWORD;
  if (!password) {
    console.warn('⚠️ Dashboard non démarré : ajoute DASHBOARD_PASSWORD dans .env.');
    return null;
  }
  if (password.length < 12) {
    console.warn('⚠️ Dashboard non démarré : DASHBOARD_PASSWORD doit contenir au moins 12 caractères.');
    return null;
  }
  const host = process.env.DASHBOARD_HOST || '0.0.0.0';
  const configuredPort = Number(process.env.DASHBOARD_PORT);
  const port = Number.isInteger(configuredPort) && configuredPort >= 0 && configuredPort <= 65535 ? configuredPort : 3000;
  server = http.createServer((req, res) => handler(req, res).catch(error => {
    runtime.recordError('dashboard', error);
    if (!res.headersSent) json(res, 500, { error: 'Erreur interne du dashboard' }); else res.end();
  }));
  server.requestTimeout = 30000;
  server.headersTimeout = 35000;
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`⚠️ Dashboard : le port ${port} est déjà occupé. Le bot continue SANS dashboard (vérifie qu'aucun autre processus n'utilise ce port).`);
      server = null;
      return;
    }
    console.error('❌ Erreur dashboard :', err.message);
  });
  server.listen(port, host, () => console.log(`🖥️ Dashboard franck-bot : http://${host}:${server.address().port}`));
  return server;
}

function stopDashboard() { return new Promise(resolve => { if (!server) return resolve(); server.close(() => { server = null; resolve(); }); }); }

module.exports = { startDashboard, stopDashboard, overviewData, assets: { CSS, APP_JS } };
