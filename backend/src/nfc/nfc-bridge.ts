import * as http from 'node:http';
import { HttpException } from '@nestjs/common';
import { NfcService } from './nfc.service';

const HOST = '127.0.0.1';
const PORT = Number(process.env.NFC_BRIDGE_PORT || 3939);
const MAX_BODY_BYTES = 64 * 1024;

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  setCorsHeaders(res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error('Payload terlalu besar.'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Body JSON harus berupa objek.'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('Body JSON tidak valid.'));
      }
    });

    req.on('error', (err) => {
      reject(err);
    });
  });
}

function resolveErrorResponse(err: unknown): { status: number; message: string } {
  if (err instanceof HttpException) {
    const status = err.getStatus();
    const response = err.getResponse();
    const message =
      typeof response === 'string'
        ? response
        : typeof response === 'object' &&
            response !== null &&
            'message' in response
          ? String((response as { message: unknown }).message)
          : err.message;
    return { status, message };
  }

  if (err instanceof Error) {
    return { status: 500, message: err.message };
  }

  return { status: 500, message: 'Terjadi kesalahan pada NFC bridge.' };
}

async function main(): Promise<void> {
  const nfcService = new NfcService();
  nfcService.onModuleInit();

  const server = http.createServer(async (req, res) => {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const urlPath = (req.url || '/').split('?')[0];

    try {
      if (req.method === 'GET' && urlPath === '/status') {
        await nfcService.ensureReaders();
        sendJson(res, 200, nfcService.getStatus());
        return;
      }

      if (req.method === 'POST' && urlPath === '/tap') {
        const result = await nfcService.waitForTapUid(15000);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && urlPath === '/write') {
        let body: Record<string, unknown>;
        try {
          body = await readJsonBody(req);
        } catch (parseErr) {
          sendJson(res, 400, {
            message:
              parseErr instanceof Error
                ? parseErr.message
                : 'Body JSON tidak valid.',
          });
          return;
        }

        const rawText = body.rawText;
        if (typeof rawText !== 'string' || rawText.trim().length === 0) {
          sendJson(res, 400, {
            message: 'Field rawText wajib berupa string non-kosong.',
          });
          return;
        }

        const result = await nfcService.writeTicketTag(() => rawText, 15000);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && urlPath === '/read') {
        const result = await nfcService.readTicketTag(15000);
        sendJson(res, 200, result);
        return;
      }

      sendJson(res, 404, { message: 'Endpoint tidak ditemukan.' });
    } catch (err) {
      const { status, message } = resolveErrorResponse(err);
      sendJson(res, status, { message });
    }
  });

  server.on('error', (err) => {
    console.error(`[NFC Bridge] Server error: ${err.message}`);
    nfcService.onModuleDestroy();
    process.exit(1);
  });

  const shutdown = () => {
    console.log('\n[NFC Bridge] Mematikan layanan NFC bridge...');
    nfcService.onModuleDestroy();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 1000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(PORT, HOST, () => {
    console.log(
      `[NFC Bridge] Berjalan di http://${HOST}:${PORT} (menunggu reader ACS ACR122...)`,
    );
  });
}

void main();
