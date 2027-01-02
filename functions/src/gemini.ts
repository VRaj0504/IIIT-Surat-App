

import {HttpsError} from "firebase-functions/v2/https";

export const GEMINI_MODEL = "gemini-3.6-flash";

// The one switch for every Gemini feature. While it is false nothing is sent to Gemini, so it costs nothing.
// To bring AI back: change false to true and deploy the functions. Poster and timetable scans don't use Gemini.
export const AI_ON: boolean = false;

/** Call before counting the daily limit, so a paused feature doesn't use up anyone's tries. */
export function requireAi(instead = "Please try again later."): void {
  if (!AI_ON) throw new HttpsError("failed-precondition", `AI help is paused for now. ${instead}`);
}

export type GeminiPart =
  | {text: string}
  | {inline_data: {mime_type: string; data: string}};

type GeminiResponse = {
  candidates?: {
    finishReason?: string;
    content?: {parts?: {text?: string}[]};
  }[];
  promptFeedback?: {blockReason?: string};
};

export async function geminiJson(options: {
  apiKey: string;
  parts: GeminiPart[];
  systemInstruction?: string;
  maxOutputTokens: number;
}): Promise<unknown> {
  requireAi();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {"Content-Type": "application/json", "x-goog-api-key": options.apiKey},
    body: JSON.stringify({
      ...(options.systemInstruction ? {systemInstruction: {parts: [{text: options.systemInstruction}]}} : {}),
      contents: [{role: "user", parts: options.parts}],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        maxOutputTokens: options.maxOutputTokens,
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini API error: ${response.status} ${await response.text()}`);
  }

  const data = (await response.json()) as GeminiResponse;
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  if (!text) {
    throw new Error(`Gemini returned no text (${data.promptFeedback?.blockReason ?? candidate?.finishReason ?? "unknown reason"})`);
  }

  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`Gemini returned invalid JSON (finishReason: ${candidate?.finishReason ?? "unknown"})`);
  }
}

export type GeminiTurn = {role: "user" | "model"; text: string};

export async function geminiChat(options: {
  apiKey: string;
  turns: GeminiTurn[];
  systemInstruction: string;
  maxOutputTokens: number;
}): Promise<string> {
  requireAi();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: {"Content-Type": "application/json", "x-goog-api-key": options.apiKey},
    body: JSON.stringify({
      systemInstruction: {parts: [{text: options.systemInstruction}]},
      contents: options.turns.map((t) => ({role: t.role, parts: [{text: t.text}]})),
      generationConfig: {temperature: 0.3, maxOutputTokens: options.maxOutputTokens},
    }),
  });
  if (!response.ok) {
    throw new Error(`Gemini API error: ${response.status} ${await response.text()}`);
  }
  const data = (await response.json()) as GeminiResponse;
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  if (!text) {
    throw new Error(`Gemini returned no text (${data.promptFeedback?.blockReason ?? candidate?.finishReason ?? "unknown reason"})`);
  }
  return text;
}
