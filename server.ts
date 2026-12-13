import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const app = express();

app.use(express.json({ limit: '6mb' }));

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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rodri Cloud server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
