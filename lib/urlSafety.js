'use strict';

const dns = require('dns').promises;
const net = require('net');

function isPrivateIp(address) {
  if (net.isIPv4(address)) {
    const [a,b] = address.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      a >= 224;
  }
  if (net.isIPv6(address)) {
    const value = address.toLowerCase();
    return value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') ||
      value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb') ||
      value.startsWith('::ffff:127.') || value.startsWith('::ffff:10.') || value.startsWith('::ffff:192.168.');
  }
  return true;
}

async function validatePublicUrl(value, { protocols = ['http:', 'https:'] } = {}) {
  const raw = String(value || '').trim();
  if (!raw) throw new Error('URL manquante');
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (!protocols.includes(url.protocol)) throw new Error('Protocole URL non autorisé');
  if (url.username || url.password) throw new Error('Les identifiants dans une URL sont interdits');
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname || ['localhost','localhost.localdomain'].includes(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) throw new Error('Adresse locale interdite');
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error('Adresse IP privée interdite');
  } else {
    const answers = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!answers.length || answers.some(item => isPrivateIp(item.address))) throw new Error('Cette adresse résout vers un réseau privé');
  }
  url.hash = '';
  return url;
}

module.exports = { validatePublicUrl, isPrivateIp };
