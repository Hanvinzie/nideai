import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  SceneOutputSchema,
  type PersonaId,
  type SceneOutput,
  type SceneTurn,
} from "@app/shared-contracts";
import { env } from "../../config/env.js";
import { PERSONAS } from "../../config/personas.js";
import type { MultimodalPartInput } from "../attachments/attachment.service.js";
import type { BuiltScenePrompt } from "./prompt-builder.js";

export const MAX_SPEAK_TURNS_PER_WAVE = 4;
export const MAX_TOTAL_TURNS_PER_WAVE = 5;
export const GEMINI_TEMPERATURE = 0.9;
export const GEMINI_TOP_P = 0.95;

export type EnforceSceneConstraintsOptions = {
  maxSpeakTurns?: number;
  maxReactTurns?: number;
};

const PERSONA_IDS: readonly PersonaId[] = PERSONAS.map((p) => p.id);

const GEMINI_SCENE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    turns: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          speaker_id: {
            type: Type.STRING,
            enum: [...PERSONA_IDS],
          },
          reply_to_ref: {
            type: Type.STRING,
            nullable: true,
          },
          action: {
            type: Type.STRING,
            enum: ["SPEAK", "REACT"],
          },
          bubbles: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          emoji: {
            type: Type.STRING,
          },
          referenced_place_id: {
            type: Type.STRING,
            enum: ["p1", "p2", "p3", "p4", "p5"],
            nullable: true,
          },
          attach_place_card: {
            type: Type.BOOLEAN,
          },
          maps_search_query: {
            type: Type.STRING,
            nullable: true,
          },
        },
        required: ["speaker_id", "reply_to_ref", "action"],
      },
    },
    silent_members: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ["turns", "silent_members"],
};

export interface LlmSceneClient {
  generateJson(
    prompt: BuiltScenePrompt,
    model: string,
    attachment?: MultimodalPartInput | null,
  ): Promise<string>;
}

export function createGeminiSceneClient(
  apiKey: string | undefined = env.GEMINI_API_KEY,
): LlmSceneClient | null {
  const trimmedKey = apiKey?.trim();
  if (!trimmedKey) {
    return null;
  }

  const ai = new GoogleGenAI({ apiKey: trimmedKey });

  return {
    async generateJson(
      prompt: BuiltScenePrompt,
      model: string,
      attachment?: MultimodalPartInput | null,
    ): Promise<string> {
      const contents = attachment
        ? [
            {
              inlineData: {
                mimeType: attachment.mimeType,
                data: attachment.base64,
              },
            },
            {
              text: `${prompt.userPrompt}\n\n[User melampirkan ${attachment.kind === "image" ? "gambar" : "dokumen"}: "${attachment.fileName}". Tanggapi secara natural sesuai isi lampiran tersebut.]`,
            },
          ]
        : prompt.userPrompt;

      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: prompt.systemInstruction,
          responseMimeType: "application/json",
          responseSchema: GEMINI_SCENE_SCHEMA,
          temperature: GEMINI_TEMPERATURE,
          topP: GEMINI_TOP_P,
        },
      });

      return response.text ?? "";
    },
  };
}

function sanitizeBubbles(bubbles: readonly string[] | undefined): string[] {
  if (!bubbles) {
    return [];
  }
  return bubbles
    .map((b) => b.trim())
    .filter((b) => b.length > 0)
    .slice(0, 3)
    .map((b) => (b.length > 280 ? `${b.slice(0, 277)}...` : b));
}

export function enforceSceneConstraints(
  raw: SceneOutput,
  options: EnforceSceneConstraintsOptions = {},
): SceneOutput {
  const effectiveMaxSpeak = Math.min(
    MAX_SPEAK_TURNS_PER_WAVE,
    Math.max(0, Math.floor(options.maxSpeakTurns ?? MAX_SPEAK_TURNS_PER_WAVE)),
  );
  const effectiveMaxReact =
    options.maxReactTurns !== undefined
      ? Math.min(
          MAX_TOTAL_TURNS_PER_WAVE,
          Math.max(0, Math.floor(options.maxReactTurns)),
        )
      : undefined;

  const keptTurns: SceneTurn[] = [];
  const silentSet = new Set<string>(raw.silent_members);
  const seenSpeakers = new Set<string>();
  let speakCount = 0;
  let reactCount = 0;

  for (const turn of raw.turns) {
    if (seenSpeakers.has(turn.speaker_id)) {
      continue;
    }

    if (keptTurns.length >= MAX_TOTAL_TURNS_PER_WAVE) {
      silentSet.add(turn.speaker_id);
      continue;
    }

    if (turn.action === "SPEAK") {
      const bubbles = sanitizeBubbles(turn.bubbles);
      if (bubbles.length === 0) {
        silentSet.add(turn.speaker_id);
        continue;
      }

      if (speakCount >= effectiveMaxSpeak) {
        silentSet.add(turn.speaker_id);
        continue;
      }

      speakCount += 1;
      seenSpeakers.add(turn.speaker_id);
      keptTurns.push({
        speaker_id: turn.speaker_id,
        reply_to_ref: turn.reply_to_ref,
        action: "SPEAK",
        bubbles,
        referenced_place_id: turn.referenced_place_id ?? null,
        attach_place_card: turn.attach_place_card ?? false,
        maps_search_query: turn.maps_search_query?.trim() || null,
      });
    } else {
      const emoji = (turn.emoji ?? "").trim();
      if (!emoji) {
        silentSet.add(turn.speaker_id);
        continue;
      }
      if (effectiveMaxReact !== undefined && reactCount >= effectiveMaxReact) {
        silentSet.add(turn.speaker_id);
        continue;
      }
      reactCount += 1;
      seenSpeakers.add(turn.speaker_id);
      keptTurns.push({
        speaker_id: turn.speaker_id,
        reply_to_ref: turn.reply_to_ref,
        action: "REACT",
        emoji: emoji.slice(0, 8),
        attach_place_card: false,
      });
    }
  }

  for (const turn of keptTurns) {
    silentSet.delete(turn.speaker_id);
  }

  return SceneOutputSchema.parse({
    turns: keptTurns,
    silent_members: Array.from(silentSet),
  });
}

function emptyScene(): SceneOutput {
  return {
    turns: [],
    silent_members: PERSONAS.map((p) => p.id),
  };
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith("```")) {
    return trimmed;
  }
  return trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export type SceneGeneratorDeps = {
  client?: LlmSceneClient | null;
  model?: string;
};

export function createSceneGenerator(deps: SceneGeneratorDeps = {}) {
  const model = deps.model ?? env.GEMINI_MODEL;

  async function generateScene(
    prompt: BuiltScenePrompt,
    constraints?: EnforceSceneConstraintsOptions,
    attachment?: MultimodalPartInput | null,
  ): Promise<SceneOutput> {
    const client =
      deps.client !== undefined ? deps.client : createGeminiSceneClient();
    if (!client) {
      return emptyScene();
    }

    let rawResponse: string;
    try {
      // Single-call policy: invoke LLM strictly once per wave.
      rawResponse = await client.generateJson(prompt, model, attachment);
    } catch (error) {
      console.error("[orchestrator] Gemini scene generation error:", error);
      return emptyScene();
    }

    if (!rawResponse || !rawResponse.trim()) {
      return emptyScene();
    }

    try {
      const parsedJson: unknown = JSON.parse(extractJsonText(rawResponse));
      const validated = SceneOutputSchema.safeParse(parsedJson);
      if (!validated.success) {
        console.warn(
          "[orchestrator] SceneOutput validation failed:",
          validated.error.issues,
        );
        return emptyScene();
      }
      return enforceSceneConstraints(validated.data, constraints);
    } catch (error) {
      console.warn("[orchestrator] Failed to parse LLM JSON output:", error);
      return emptyScene();
    }
  }

  return {
    generateScene,
  };
}

export const sceneGenerator = createSceneGenerator();
