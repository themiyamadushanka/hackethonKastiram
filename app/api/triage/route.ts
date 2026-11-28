import { NextResponse } from 'next/server';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface TriageRequestBody {
  driverName?: string;
  triggerReason?: string;
  gps?: { lat: number; lng: number };
  medicalProfile?: {
    bloodType?: string;
    allergies?: string;
    conditions?: string;
    emergencyContact?: string;
  };
  metrics?: {
    alertness?: number;
    eyesClosed?: boolean;
    headDropped?: boolean;
    blinksPerMin?: number;
  };
  snapshotBase64?: string;
}

export async function POST(req: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return NextResponse.json(
      {
        error:
          'GEMINI_API_KEY is not configured in server environment secrets. Add a valid key in Settings > Secrets.',
      },
      { status: 503 }
    );
  }

  let body: TriageRequestBody;
  try {
    body = (await req.json()) as TriageRequestBody;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request payload.' },
      { status: 400 }
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const driverName = (body.driverName || 'Unknown Driver').slice(0, 100);
  const triggerReason = (
    body.triggerReason ||
    'Unresponsive driver detected after 10-second verification countdown'
  ).slice(0, 200);
  const profile = body.medicalProfile || {};
  const gpsText = body.gps
    ? `${body.gps.lat.toFixed(5)}, ${body.gps.lng.toFixed(5)}`
    : 'Unavailable';

  const promptText = [
    `Generate an ultra-concise ER triage dispatch brief for incoming emergency responders.`,
    `Driver: ${driverName}`,
    `Trigger: ${triggerReason}`,
    `Blood Type: ${profile.bloodType || 'Unknown'}`,
    `Allergies: ${profile.allergies || 'None reported'}`,
    `Conditions: ${profile.conditions || 'None reported'}`,
    `Emergency Contact: ${profile.emergencyContact || 'Not provided'}`,
    `GPS: ${gpsText}`,
    `Telemetry: Alertness ${body.metrics?.alertness ?? 15}%, Eyes Closed: ${Boolean(body.metrics?.eyesClosed)}, Head Dropped: ${Boolean(body.metrics?.headDropped)}.`,
    `Provide 4 crisp, high-priority clinical bullet points (under 14 words each) covering suspected event, key medical alerts, airway/bystander action, and ER prep.`,
  ].join('\n');

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (body.snapshotBase64 && body.snapshotBase64.startsWith('data:image/')) {
    const commaIdx = body.snapshotBase64.indexOf(',');
    if (commaIdx > -1) {
      const header = body.snapshotBase64.slice(5, commaIdx);
      const mimeType = header.split(';')[0] || 'image/jpeg';
      const base64Data = body.snapshotBase64.slice(commaIdx + 1);
      if (base64Data.length > 0 && base64Data.length < 250000) {
        parts.push({
          inlineData: {
            mimeType,
            data: base64Data,
          },
        });
      }
    }
  }
  parts.push({ text: promptText });

  const requestConfig = {
    systemInstruction:
      'You are an emergency medical dispatch triage assistant. Return strictly factual, concise clinical triage bullets suitable for paramedics and ER staff. No disclaimers or filler.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        headline: {
          type: Type.STRING,
          description: 'Short 4-6 word ER triage headline.',
        },
        bullets: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Exactly 4 concise clinical action bullets.',
        },
      },
      required: ['headline', 'bullets'],
    },
  };

  try {
    let response;
    try {
      response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          ...requestConfig,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
    } catch (primaryErr) {
      const msg = primaryErr instanceof Error ? primaryErr.message : '';
      if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
        response = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: { parts },
          config: requestConfig,
        });
      } else {
        throw primaryErr;
      }
    }

    const raw = (response.text ?? '').trim();
    const parsed = JSON.parse(raw) as { headline?: string; bullets?: string[] };
    const bullets = Array.isArray(parsed.bullets)
      ? parsed.bullets.slice(0, 5).map((b) => String(b).trim()).filter(Boolean)
      : [];
    const headline = parsed.headline?.trim() || 'Driver Medical Incapacity Alert';
    const triageBrief = [
      headline,
      ...bullets.map((item) => `• ${item}`),
    ].join('\n');

    return NextResponse.json({
      headline,
      bullets,
      triageBrief,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to generate ER triage brief.';
    console.error('Gemini triage generation error:', message);
    return NextResponse.json(
      { error: `ER triage AI service error: ${message}` },
      { status: 502 }
    );
  }
}
