'use strict';

const fs = require('fs');
const path = require('path');
const database = require('./database');
const runtime = require('./runtime');
const apiHealth = require('./apiHealth');
const logger = require('./logger');

let started = false;
let reminderTimer;
let maintenanceTimer;

async function deliverReminders() {
  const sock = runtime.getSocket();
  if (!sock || runtime.getPublicState().connection !== 'open') return;
  for (const reminder of database.getDueReminders(20)) {
    try {
      await sock.sendMessage(reminder.chat_id, {
        text: `⏰ *Rappel #${reminder.id}*\n\n${reminder.message}`,
        mentions: reminder.user_id ? [reminder.user_id] : [],
      });
      database.markReminderSent(reminder.id);
    } catch (error) {
      runtime.recordError('reminder-delivery', error);
    }
  }
}

async function maintenance() {
  logger.cleanup(Number(database.getSetting('logRetentionDays', 7)));
  const today = new Date().toISOString().slice(0, 10);
  if (database.getSetting('lastBackupDate', '') !== today) {
    try {
      await database.backup();
      database.setSetting('lastBackupDate', today);
    } catch (error) {
      runtime.recordError('database-backup', error);
    }
  }
  const backupDir = path.join(__dirname, '..', 'data', 'backups');
  try {
    const cutoff = Date.now() - Number(database.getSetting('backupRetentionDays', 7)) * 86400000;
    for (const file of fs.readdirSync(backupDir)) {
      const fullPath = path.join(backupDir, file);
      if (fs.statSync(fullPath).mtimeMs < cutoff) fs.unlinkSync(fullPath);
    }
  } catch {}
}

function startServices() {
  if (started) return;
  started = true;
  apiHealth.start();
  reminderTimer = setInterval(deliverReminders, 10_000);
  reminderTimer.unref?.();
  maintenanceTimer = setInterval(maintenance, 60 * 60 * 1000);
  maintenanceTimer.unref?.();
  setTimeout(maintenance, 5000).unref?.();
}

function stopServices() {
  if (reminderTimer) clearInterval(reminderTimer);
  if (maintenanceTimer) clearInterval(maintenanceTimer);
  apiHealth.stop();
  started = false;
}

module.exports = { startServices, stopServices, deliverReminders, maintenance };
