'use strict';

function sanitizeError(error, max = 800) {
  let text = String(error?.message || error || 'Erreur inconnue');
  for (const [name, value] of Object.entries(process.env)) {
    if (!/(KEY|TOKEN|SECRET|PASSWORD)/i.test(name) || !value || value.length < 4) continue;
    text = text.split(value).join('[SECRET MASQUÉ]');
  }
  text = text
    .replace(/([?&](?:api_?key|key|token|secret|password)=)[^&\s]+/gi, '$1[MASQUÉ]')
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer [MASQUÉ]')
    .replace(/[\u0000-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, max);
}

module.exports = { sanitizeError };
