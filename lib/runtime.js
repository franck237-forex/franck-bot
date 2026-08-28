'use strict';

const os = require('os');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const database = require('./database');
const logger = require('./logger');
const settings = require('../settings');

const events = new EventEmitter();
const state = {
  startedAt: new Date().toISOString(),
  connection: 'offline',
  connectionChangedAt: new Date().toISOString(),
  botUser: null,
  socket: null,
  qrAvailable: false,
  reconnects: 0,
  messagesProcessed: 0,
  commandsProcessed: 0,
  commandErrors: 0,
  runtimeErrors: 0,
  lastMessageAt: null,
  lastCommandAt: null,
};

function emit() { events.emit('change', getPublicState()); }

function setSocket(socket) {
  state.socket = socket || null;
  if (socket?.user) state.botUser = {
    id: socket.user.id || '',
    name: socket.user.name || settings.botName,
  };
  emit();
}

function setConnection(connection, details = {}) {
  state.connection = connection || 'offline';
  state.connectionChangedAt = new Date().toISOString();
  state.qrAvailable = Boolean(details.qrAvailable);
  if (details.botUser) state.botUser = details.botUser;
  if (details.reconnect) state.reconnects += 1;
  emit();
}

function markMessage() {
  state.messagesProcessed += 1;
  state.lastMessageAt = new Date().toISOString();
}

function markCommand(success = true) {
  state.commandsProcessed += 1;
  if (!success) state.commandErrors += 1;
  state.lastCommandAt = new Date().toISOString();
}

function recordError(scope, error) {
  state.runtimeErrors += 1;
  try { database.recordError(scope, error); } catch {}
  try { logger.error(scope, error); } catch {}
  events.emit('error-recorded', { scope, message: String(error?.message || error) });
}

function diskInfo() {
  try {
    const stats = fs.statfsSync(path.resolve(__dirname, '..'));
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    return { total, free, used: total - free, usedPercent: total ? Math.round(((total - free) / total) * 1000) / 10 : 0 };
  } catch { return { total: 0, free: 0, used: 0, usedPercent: 0 }; }
}

function getPublicState() {
  const memory = process.memoryUsage();
  return {
    botName: settings.botName,
    owner: settings.botOwner,
    ownerNumber: settings.ownerNumber,
    version: settings.version,
    startedAt: state.startedAt,
    uptimeSeconds: Math.floor(process.uptime()),
    connection: state.connection,
    connectionChangedAt: state.connectionChangedAt,
    qrAvailable: state.qrAvailable,
    reconnects: state.reconnects,
    botUser: state.botUser,
    messagesProcessed: state.messagesProcessed,
    commandsProcessed: state.commandsProcessed,
    commandErrors: state.commandErrors,
    runtimeErrors: state.runtimeErrors,
    lastMessageAt: state.lastMessageAt,
    lastCommandAt: state.lastCommandAt,
    memory: { rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal },
    cpu: { load1: os.loadavg()[0], cores: os.cpus().length },
    disk: diskInfo(),
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
  };
}

function getSocket() { return state.socket; }

module.exports = { events, setSocket, getSocket, setConnection, markMessage, markCommand, recordError, getPublicState };
