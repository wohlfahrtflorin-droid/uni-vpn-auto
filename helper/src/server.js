import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDataDir, getLogPath, loadConfig, saveConfig } from './config.js';
import { VpnController } from './controller.js';
import { hasStoredCredentials, loadCredentials } from './credential-store.js';
import { CiscoVpnClient } from './vpn-client.js';
import { getCurrentWifiSsid } from './wifi.js';

function createLogger() {
  ensureDataDir();
  const logPath = getLogPath();
  const write = (level, msg) => {
    const line = `[${new Date().toISOString()}] [${level}] ${msg}\n`;
    try {
      fs.appendFileSync(logPath, line, 'utf8');
    } catch {
      // ignore log file write failures
    }
    if (level === 'ERROR') {
      console.error(line.trim());
    } else {
      console.log(line.trim());
    }
  };
  return {
    info: (m) => write('INFO', m),
    warn: (m) => write('WARN', m),
    error: (m) => write('ERROR', m),
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!data.trim()) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function startServer() {
  const logger = createLogger();
  const config = loadConfig();

  const vpnClient = new CiscoVpnClient({
    vpnCliPath: config.vpnCliPath,
    closeGuiBeforeConnect: config.closeGuiBeforeConnect,
    logger,
  });

  const controller = new VpnController({
    config,
    saveConfig,
    vpnClient,
    loadCredentials,
    hasStoredCredentials,
    getWifiSsid: getCurrentWifiSsid,
    logger,
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${config.host}:${config.port}`);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    try {
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, pid: process.pid });
      }

      if (req.method === 'GET' && url.pathname === '/api/status') {
        return sendJson(res, 200, controller.getStatus());
      }

      if (req.method === 'POST' && url.pathname === '/api/heartbeat') {
        const body = await readJsonBody(req);
        const status = await controller.reportTabs(body);
        return sendJson(res, 200, status);
      }

      if (req.method === 'POST' && url.pathname === '/api/connect') {
        const status = await controller.connect({ manual: true });
        return sendJson(res, 200, status);
      }

      if (req.method === 'POST' && url.pathname === '/api/disconnect') {
        const status = await controller.disconnect();
        return sendJson(res, 200, status);
      }

      if (req.method === 'POST' && url.pathname === '/api/auto') {
        const body = await readJsonBody(req);
        const status = controller.setAutoEnabled(Boolean(body.enabled));
        await controller.reconcile();
        return sendJson(res, 200, status);
      }

      if (req.method === 'PUT' && url.pathname === '/api/config') {
        const body = await readJsonBody(req);
        const status = controller.updateConfig(body);
        return sendJson(res, 200, status);
      }

      if (req.method === 'POST' && url.pathname === '/api/shutdown') {
        sendJson(res, 200, { ok: true });
        logger.info('Shutdown requested via API.');
        setTimeout(() => process.exit(0), 100);
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      logger.error(`HTTP ${req.method} ${url.pathname} error: ${err.message}`);
      sendJson(res, 500, { error: err.message });
    }
  });

  server.listen(config.port, config.host, async () => {
    logger.info(`uni-vpn-auto helper listening on http://${config.host}:${config.port}`);
    await controller.tick();
  });

  const intervalMs = Math.max(2000, (config.pollIntervalSeconds || 5) * 1000);
  const pollTimer = setInterval(() => {
    controller.tick().catch((err) => logger.error(`Poll tick error: ${err.message}`));
  }, intervalMs);

  const shutdown = () => {
    clearInterval(pollTimer);
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { server, controller };
}

// Run when executed directly
const currentFile = path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
const entryFile = process.argv[1] ? path.resolve(process.argv[1]).toLowerCase() : '';
if (currentFile === entryFile) {
  startServer();
}
