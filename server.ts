import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '6mb' }));

function readFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = readFirebaseProjectId();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no está configurada en el servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface AlarmAnalysisResult {
  fireDetected: boolean;
  assaultDetected: boolean;
  confidence: number;
  reason: string;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (!cleaned) return {};
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]) as Record<string, unknown>;
    }
    throw new Error('La respuesta del sensor IA no tuvo formato válido.');
  }
}

app.post('/api/alarm-analyze', async (req, res) => {
  try {
    const body = req.body as { imageBase64?: string; mimeType?: string };
    const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const imageBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const rawMime = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const mimeType = ALLOWED_IMAGE_MIME_TYPES.has(rawMime) ? rawMime : 'image/jpeg';

    if (!imageBase64) {
      res.status(400).json({ error: 'Se requiere una captura de imagen de la cámara.' });
      return;
    }

    if (imageBase64.length > 5_000_000) {
      res.status(400).json({ error: 'La captura de imagen excede el tamaño máximo permitido.' });
      return;
    }

    const ai = getGeminiClient();

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: imageBase64,
            },
          },
          {
            text: 'Sensor seguridad: detecta fuego activo/humo denso (fireDetected) o asalto/arma/agresión (assaultDetected). Evita falsas alarmas. Responde solo JSON.',
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        maxOutputTokens: 120,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            fireDetected: {
              type: Type.BOOLEAN,
              description: 'Fuego activo, llamas o humo denso.',
            },
            assaultDetected: {
              type: Type.BOOLEAN,
              description: 'Asalto, arma o agresión violenta.',
            },
            confidence: {
              type: Type.NUMBER,
              description: 'Confianza 0-100.',
            },
            reason: {
              type: Type.STRING,
              description: 'Resumen breve en español (máx 12 palabras).',
            },
          },
          required: ['fireDetected', 'assaultDetected', 'confidence', 'reason'],
        },
      },
    });

    const rawText = response.text ?? '{}';
    const parsed = extractJsonObject(rawText) as Partial<AlarmAnalysisResult>;

    const result: AlarmAnalysisResult = {
      fireDetected: Boolean(parsed.fireDetected),
      assaultDetected: Boolean(parsed.assaultDetected),
      confidence:
        typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
          ? Math.min(100, Math.max(0, Math.round(parsed.confidence)))
          : 0,
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim()
          ? parsed.reason.trim()
          : 'Escaneo completado sin anomalías.',
    };

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error al analizar la imagen con IA.';
    const status = message.includes('GEMINI_API_KEY') ? 500 : 502;
    res.status(status).json({ error: message });
  }
});

interface VenezuelaQuake {
  id: string;
  magnitude: number;
  place: string;
  depthKm: number;
  timeMs: number;
  source: 'USGS' | 'EMSC';
  url?: string;
}

interface QuakeCacheEntry {
  fetchedAt: number;
  quakes: VenezuelaQuake[];
}

let quakeCache: QuakeCacheEntry | null = null;

async function fetchUsgsVenezuela(): Promise<VenezuelaQuake[]> {
  const url =
    'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minlatitude=0.6&maxlatitude=12.5&minlongitude=-73.5&maxlongitude=-59.5&minmagnitude=0.1&limit=10&orderby=time';
  const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!res.ok) throw new Error(`USGS HTTP ${res.status}`);
  const data = (await res.json()) as {
    features?: Array<{
      id?: string;
      properties?: {
        mag?: number | null;
        place?: string | null;
        time?: number | null;
        url?: string | null;
      };
      geometry?: {
        coordinates?: [number, number, number];
      };
    }>;
  };

  const results: VenezuelaQuake[] = [];
  for (const f of data.features ?? []) {
    const mag = f.properties?.mag;
    const time = f.properties?.time;
    const place = f.properties?.place ?? '';
    if (typeof mag !== 'number' || typeof time !== 'number') continue;
    if (!place.toUpperCase().includes('VENEZUELA')) continue;

    results.push({
      id: `usgs-${f.id ?? time}`,
      magnitude: Number(mag.toFixed(1)),
      place,
      depthKm: typeof f.geometry?.coordinates?.[2] === 'number'
        ? Math.abs(Number(f.geometry.coordinates[2].toFixed(1)))
        : 10,
      timeMs: time,
      source: 'USGS',
      url: f.properties?.url ?? undefined,
    });
  }
  return results;
}

async function fetchEmscVenezuela(): Promise<VenezuelaQuake[]> {
  const url =
    'https://www.seismicportal.eu/fdsnws/event/1/query?format=json&minlat=0.6&maxlat=12.5&minlon=-73.5&maxlon=-59.5&limit=10';
  const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!res.ok) throw new Error(`EMSC HTTP ${res.status}`);
  const data = (await res.json()) as {
    features?: Array<{
      id?: string;
      properties?: {
        mag?: number | null;
        flynn_region?: string | null;
        time?: string | null;
        depth?: number | null;
        unid?: string | null;
      };
    }>;
  };

  const results: VenezuelaQuake[] = [];
  for (const f of data.features ?? []) {
    const mag = f.properties?.mag;
    const timeStr = f.properties?.time;
    const region = f.properties?.flynn_region ?? '';
    if (typeof mag !== 'number' || typeof timeStr !== 'string') continue;
    if (!region.toUpperCase().includes('VENEZUELA')) continue;

    const timeMs = Date.parse(timeStr);
    if (Number.isNaN(timeMs)) continue;

    results.push({
      id: `emsc-${f.properties?.unid ?? f.id ?? timeMs}`,
      magnitude: Number(mag.toFixed(1)),
      place: region,
      depthKm: typeof f.properties?.depth === 'number'
        ? Math.abs(Number(f.properties.depth.toFixed(1)))
        : 10,
      timeMs,
      source: 'EMSC',
    });
  }
  return results;
}

app.get('/api/venezuela-quakes', async (_req, res) => {
  try {
    const now = Date.now();
    if (quakeCache && now - quakeCache.fetchedAt < 15_000) {
      res.json({ quakes: quakeCache.quakes, updatedAt: quakeCache.fetchedAt });
      return;
    }

    const [usgsRes, emscRes] = await Promise.allSettled([
      fetchUsgsVenezuela(),
      fetchEmscVenezuela(),
    ]);

    const combined: VenezuelaQuake[] = [];
    if (usgsRes.status === 'fulfilled') combined.push(...usgsRes.value);
    if (emscRes.status === 'fulfilled') combined.push(...emscRes.value);

    if (usgsRes.status === 'rejected' && emscRes.status === 'rejected') {
      throw new Error('No se pudo conectar con los servicios sísmicos (USGS / EMSC).');
    }

    // Sort newest first & deduplicate events reported within 2 minutes of each other
    combined.sort((a, b) => b.timeMs - a.timeMs);
    const deduped: VenezuelaQuake[] = [];
    for (const q of combined) {
      const duplicate = deduped.some(
        (existing) =>
          Math.abs(existing.timeMs - q.timeMs) < 120_000 &&
          Math.abs(existing.magnitude - q.magnitude) <= 0.4
      );
      if (!duplicate) {
        deduped.push(q);
      }
    }

    const top = deduped.slice(0, 8);
    quakeCache = { fetchedAt: now, quakes: top };
    res.json({ quakes: top, updatedAt: now });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Error al consultar actividad sísmica en Venezuela.';
    res.status(502).json({ error: message });
  }
});

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let firebaseCertCache: CertCache | null = null;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && firebaseCertCache && now < firebaseCertCache.expiresAt) {
    return firebaseCertCache.certs;
  }

  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(7000) }
  );
  if (!res.ok) {
    throw new Error(`No se pudieron obtener certificados de Firebase (${res.status}).`);
  }

  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') ?? '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  firebaseCertCache = {
    certs,
    expiresAt: now + maxAgeSec * 1000,
  };
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string }> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Falta projectId de Firebase en el servidor.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Token Firebase inválido.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Algoritmo o kid de token inválido.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    payload.sub.length > 128 ||
    payload.email_verified !== true ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    throw new Error('Token Firebase expirado o no autorizado.');
  }

  let certs = await getFirebasePublicCerts(false);
  let cert = certs[header.kid];
  if (!cert) {
    certs = await getFirebasePublicCerts(true);
    cert = certs[header.kid];
  }
  if (!cert) {
    throw new Error('Certificado de firma Firebase desconocido.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(signatureB64, 'base64url');
  if (!verifier.verify(cert, sigBuf)) {
    throw new Error('Firma del token Firebase inválida.');
  }

  return { uid: payload.sub };
}

type WsRole = 'principal' | 'sensor';

interface CameraClient {
  ws: WebSocket;
  uid: string;
  deviceId: string;
  role: WsRole;
  sensorName: string;
  cameraActive: boolean;
  watching: boolean;
  motionPct: number;
  facingMode: 'environment' | 'user';
  focusedSensorId: string | null;
  lastFrame: { dataUrl: string; motionPct: number; ts: number } | null;
  isAlive: boolean;
}

const cameraRooms = new Map<string, Set<CameraClient>>();

function safeSendWs(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Socket closing
    }
  }
}

function broadcastRoomPresence(uid: string): void {
  const room = cameraRooms.get(uid);
  if (!room) return;

  const principals = [...room].filter((c) => c.role === 'principal');
  const sensors = [...room].filter((c) => c.role === 'sensor');

  const sensorSummary = sensors.map((s) => ({
    id: s.deviceId,
    name: s.sensorName,
    cameraActive: s.cameraActive,
    watching: s.watching,
    motionPct: s.motionPct,
    facingMode: s.facingMode,
    updatedAt: Date.now(),
  }));

  for (const p of principals) {
    safeSendWs(p.ws, {
      type: 'sensors_presence',
      sensors: sensorSummary,
    });
  }

  const watchersCount = principals.length;
  for (const s of sensors) {
    const focusedByPrincipal = principals.some((p) => p.focusedSensorId === s.deviceId);
    safeSendWs(s.ws, {
      type: 'watchers',
      count: watchersCount,
      focused: focusedByPrincipal,
    });
  }
}

function removeCameraClient(client: CameraClient): void {
  const room = cameraRooms.get(client.uid);
  if (!room) return;
  const deleted = room.delete(client);
  if (room.size === 0) {
    cameraRooms.delete(client.uid);
  } else if (deleted) {
    broadcastRoomPresence(client.uid);
  }
}

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 350 * 1024,
  });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/ws/camera-stream') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let registeredClient: CameraClient | null = null;
    let isAuthenticating = false;

    const authTimeout = setTimeout(() => {
      if (!registeredClient && ws.readyState === WebSocket.OPEN) {
        safeSendWs(ws, { type: 'error', message: 'Tiempo de autenticación agotado.' });
        ws.close(4001, 'Auth timeout');
      }
    }, 10_000);

    ws.on('pong', () => {
      if (registeredClient) {
        registeredClient.isAlive = true;
      }
    });

    ws.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'hello') {
        if (registeredClient || isAuthenticating) return;
        isAuthenticating = true;
        const idToken = typeof msg.idToken === 'string' ? msg.idToken.trim() : '';
        const deviceId = typeof msg.deviceId === 'string' ? msg.deviceId.trim() : '';
        const role: WsRole = msg.role === 'sensor' ? 'sensor' : 'principal';
        const rawName = typeof msg.sensorName === 'string' ? msg.sensorName.trim().slice(0, 40) : '';
        const sensorName = rawName || 'Sensor Extra';

        if (!idToken || !/^[a-zA-Z0-9_-]{4,64}$/.test(deviceId)) {
          isAuthenticating = false;
          safeSendWs(ws, { type: 'error', message: 'Identificador de dispositivo inválido.' });
          ws.close(4002, 'Invalid deviceId');
          return;
        }

        try {
          const { uid } = await verifyFirebaseIdToken(idToken);
          if (ws.readyState !== WebSocket.OPEN) {
            isAuthenticating = false;
            return;
          }

          clearTimeout(authTimeout);

          let room = cameraRooms.get(uid);
          if (!room) {
            room = new Set<CameraClient>();
            cameraRooms.set(uid, room);
          }

          // Replace any stale connection from the exact same deviceId
          for (const existing of [...room]) {
            if (existing.deviceId === deviceId) {
              room.delete(existing);
              try {
                existing.ws.close(4000, 'Replaced by newer connection');
              } catch {
                // Ignore
              }
            }
          }

          registeredClient = {
            ws,
            uid,
            deviceId,
            role,
            sensorName,
            cameraActive: Boolean(msg.cameraActive),
            watching: Boolean(msg.watching),
            motionPct:
              typeof msg.motionPct === 'number' && Number.isFinite(msg.motionPct)
                ? Math.min(100, Math.max(0, Math.round(msg.motionPct)))
                : 0,
            facingMode: msg.facingMode === 'user' ? 'user' : 'environment',
            focusedSensorId: null,
            lastFrame: null,
            isAlive: true,
          };

          room.add(registeredClient);
          safeSendWs(ws, { type: 'welcome', uid });
          broadcastRoomPresence(uid);

          // Immediately replay fresh cached frames to a newly-connected Principal
          if (role === 'principal') {
            const now = Date.now();
            for (const peer of room) {
              if (
                peer.role === 'sensor' &&
                peer.cameraActive &&
                peer.lastFrame &&
                now - peer.lastFrame.ts < 5_000
              ) {
                safeSendWs(ws, {
                  type: 'frame',
                  sensorId: peer.deviceId,
                  sensorName: peer.sensorName,
                  dataUrl: peer.lastFrame.dataUrl,
                  motionPct: peer.lastFrame.motionPct,
                  watching: peer.watching,
                  facingMode: peer.facingMode,
                  ts: peer.lastFrame.ts,
                });
              }
            }
          }
          isAuthenticating = false;
        } catch (err) {
          isAuthenticating = false;
          clearTimeout(authTimeout);
          safeSendWs(ws, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Autenticación rechazada.',
          });
          ws.close(4003, 'Unauthorized');
        }
        return;
      }

      if (!registeredClient) return;

      if (msg.type === 'status') {
        const nextRole: WsRole = msg.role === 'sensor' ? 'sensor' : 'principal';
        const rawName = typeof msg.sensorName === 'string' ? msg.sensorName.trim().slice(0, 40) : '';
        registeredClient.role = nextRole;
        if (rawName) registeredClient.sensorName = rawName;
        registeredClient.cameraActive = Boolean(msg.cameraActive);
        registeredClient.watching = Boolean(msg.watching);
        if (typeof msg.facingMode === 'string') {
          registeredClient.facingMode = msg.facingMode === 'user' ? 'user' : 'environment';
        }
        if (typeof msg.motionPct === 'number' && Number.isFinite(msg.motionPct)) {
          registeredClient.motionPct = Math.min(100, Math.max(0, Math.round(msg.motionPct)));
        }
        if (nextRole === 'principal' || !registeredClient.cameraActive) {
          registeredClient.lastFrame = null;
        }
        broadcastRoomPresence(registeredClient.uid);
        return;
      }

      if (msg.type === 'focus' && registeredClient.role === 'principal') {
        registeredClient.focusedSensorId =
          typeof msg.sensorId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(msg.sensorId)
            ? msg.sensorId
            : null;
        broadcastRoomPresence(registeredClient.uid);
        return;
      }

      if (msg.type === 'frame' && registeredClient.role === 'sensor') {
        const dataUrl = typeof msg.dataUrl === 'string' ? msg.dataUrl : '';
        if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > 260_000) {
          return;
        }
        const motionPct =
          typeof msg.motionPct === 'number' && Number.isFinite(msg.motionPct)
            ? Math.min(100, Math.max(0, Math.round(msg.motionPct)))
            : registeredClient.motionPct;
        const ts = Date.now();

        registeredClient.cameraActive = true;
        registeredClient.watching = Boolean(msg.watching);
        registeredClient.motionPct = motionPct;
        if (typeof msg.facingMode === 'string') {
          registeredClient.facingMode = msg.facingMode === 'user' ? 'user' : 'environment';
        }
        registeredClient.lastFrame = { dataUrl, motionPct, ts };

        const room = cameraRooms.get(registeredClient.uid);
        if (!room) return;

        const outbound = JSON.stringify({
          type: 'frame',
          sensorId: registeredClient.deviceId,
          sensorName: registeredClient.sensorName,
          dataUrl,
          motionPct,
          watching: registeredClient.watching,
          facingMode: registeredClient.facingMode,
          ts,
        });

        for (const peer of room) {
          if (
            peer.role === 'principal' &&
            peer.ws.readyState === WebSocket.OPEN &&
            peer.ws.bufferedAmount < 512 * 1024
          ) {
            try {
              peer.ws.send(outbound);
            } catch {
              // Ignore closing socket
            }
          }
        }
        return;
      }

      if (msg.type === 'command' && registeredClient.role === 'principal') {
        const targetSensorId =
          typeof msg.targetSensorId === 'string' ? msg.targetSensorId.trim() : '';
        const action = msg.action;
        if (
          action !== 'start_camera' &&
          action !== 'stop_camera' &&
          action !== 'flip_camera'
        ) {
          return;
        }
        const room = cameraRooms.get(registeredClient.uid);
        if (!room) return;

        for (const peer of room) {
          if (peer.role === 'sensor' && peer.deviceId === targetSensorId) {
            safeSendWs(peer.ws, {
              type: 'command',
              action,
              fromDeviceId: registeredClient.deviceId,
            });
          }
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (registeredClient) {
        removeCameraClient(registeredClient);
        registeredClient = null;
      }
    });

    ws.on('error', () => {
      clearTimeout(authTimeout);
      if (registeredClient) {
        removeCameraClient(registeredClient);
        registeredClient = null;
      }
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const room of cameraRooms.values()) {
      for (const client of [...room]) {
        if (!client.isAlive) {
          try {
            client.ws.terminate();
          } catch {
            // Ignore
          }
          removeCameraClient(client);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          try {
            client.ws.ping();
          } catch {
            // Ignore
          }
        }
      }
    }
  }, 25_000);

  httpServer.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Rodri Cloud server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
