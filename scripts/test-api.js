'use strict';

const assert = require('assert');
const { COMMANDS, isFreeApiCommand, handleFreeApiCommand } = require('../commands/freeapi');

async function run() {
  assert(COMMANDS.size >= 40, 'La liste des alias API semble incomplète');
  for (const command of ['apis', 'apistatus', 'meteo', 'weather', 'convert', 'pays', 'wiki', 'animeinfo', 'pokemon', 'crypto', 'priere', 'coran', 'apod', 'qr', 'feries', 'seisme', 'issnow']) {
    assert(isFreeApiCommand(`.${command} test`), `Commande non reconnue : ${command}`);
  }
  assert(!isFreeApiCommand('.commande-inconnue'), 'Une commande inconnue ne doit pas être reconnue');
  assert.strictEqual(typeof require('../commands/ss').handleSsCommand, 'function', 'Contrat de la commande .ss invalide');
  assert.strictEqual(typeof require('../commands/ai'), 'function', 'Contrat de la commande IA invalide');
  assert.strictEqual(typeof require('../commands/gif'), 'function', 'Contrat de la commande GIF invalide');

  const messages = [];
  const sock = { async sendMessage(_chatId, payload) { messages.push(payload); return payload; } };
  const message = { key: { id: 'test' } };

  await handleFreeApiCommand(sock, 'test@s.whatsapp.net', message, '.apis');
  assert(messages.at(-1)?.text?.includes('Commandes API gratuites'), '.apis ne répond pas correctement');

  await handleFreeApiCommand(sock, 'test@s.whatsapp.net', message, '.apistatus');
  assert(messages.at(-1)?.text?.includes('GEMINI_API_KEY'), '.apistatus ne répond pas correctement');

  await handleFreeApiCommand(sock, 'test@s.whatsapp.net', message, '.qr Bonjour Franck');
  assert(messages.at(-1)?.image?.url?.includes('api.qrserver.com'), '.qr ne prépare pas une image');

  await handleFreeApiCommand(sock, 'test@s.whatsapp.net', message, '.meteo');
  assert(messages.at(-1)?.text?.includes('Paramètre manquant'), 'Les erreurs de validation ne sont pas lisibles');

  console.log(`API smoke tests OK — ${COMMANDS.size} alias reconnus`);
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
