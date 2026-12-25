// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import {
  type Content,
  type FunctionDeclaration,
  GoogleGenAI,
  type Part,
  type Schema,
  ThinkingLevel as GenAiThinkingLevel,
  Type,
} from '@google/genai';
import { type ThinkingLevel, nextCoreId } from '../../protocol';
import { ATRIUM_TOOLS } from '../tools';
import {
  type AtriumJsonSchema,
  type AtriumToolDefinition,
  HostAiAdapterError,
  type HostAiProviderAdapter,
  type HostAiToolCall,
  type ProviderTurnRequest,
  type ProviderTurnResponse,
  classifyHostAiError,
} from '../types';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen' as const;
export const GEMINI_MODEL_PRESETS: readonly string[] = [DEFAULT_GEMINI_MODEL];

export interface GeminiAdapterConfig {
  /** Session-only in-memory API key. Never persisted to localStorage or bundled via env. */
  apiKey: string;
  model: string;
  thinkingLevel: ThinkingLevel;
}

export interface GenAiGenerateContentResponseLike {
  candidates?: Array<{
    content?: Content;
  }>;
  usageMetadata?: {
    thoughtsTokenCount?: number;
  };
}

export interface GenAiClientLike {
  models: {
    generateContent: (params: {
      model: string;
      contents: Content[];
      config?: {
        systemInstruction?: string;
        tools?: Array<{ functionDeclarations: FunctionDeclaration[] }>;
        thinkingConfig?: {
          includeThoughts?: boolean;
          thinkingLevel?: GenAiThinkingLevel;
        };
      };
    }) => Promise<GenAiGenerateContentResponseLike>;
  };
}

function toGenAiSchema(schema: AtriumJsonSchema): Schema {
  const typeMap: Record<AtriumJsonSchema['type'], Type> = {
    object: Type.OBJECT,
    string: Type.STRING,
    number: Type.NUMBER,
    boolean: Type.BOOLEAN,
    array: Type.ARRAY,
  };
  const out: Schema = {
    type: typeMap[schema.type],
    ...(schema.description ? { description: schema.description } : {}),
    ...(schema.required ? { required: schema.required } : {}),
    ...(schema.enum ? { enum: schema.enum } : {}),
  };
  if (schema.properties) {
    const props: Record<string, Schema> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      props[k] = toGenAiSchema(v);
    }
    out.properties = props;
  }
  if (schema.items) {
    out.items = toGenAiSchema(schema.items);
  }
  return out;
}

export function toGeminiFunctionDeclarations(
  tools: readonly AtriumToolDefinition[]
): FunctionDeclaration[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: toGenAiSchema(tool.parameters),
  }));
}

export const SYSTEM2_TOOL_DECLARATIONS: FunctionDeclaration[] =
  toGeminiFunctionDeclarations(ATRIUM_TOOLS);

function mapThinkingLevel(level: ThinkingLevel): GenAiThinkingLevel {
  switch (level) {
    case 'minimal':
      return GenAiThinkingLevel.MINIMAL;
    case 'low':
      return GenAiThinkingLevel.LOW;
    case 'medium':
      return GenAiThinkingLevel.MEDIUM;
    case 'high':
      return GenAiThinkingLevel.HIGH;
    case 'xhigh':
      return GenAiThinkingLevel.XHIGH;
  }
}

/**
 * Gemini Host AI Adapter powered by the official `@google/genai` SDK.
 * Preserves exact raw `Content` parts (including `thoughtSignature`) across turns.
 */
export class GeminiProviderAdapter implements HostAiProviderAdapter {
  public readonly providerId = 'gemini' as const;
  public readonly label = 'Google Gemini';
  private readonly getConfig: () => GeminiAdapterConfig;
  private readonly clientFactory: (apiKey: string) => GenAiClientLike;

  constructor(
    getConfig: () => GeminiAdapterConfig,
    clientFactory?: (apiKey: string) => GenAiClientLike
  ) {
    this.getConfig = getConfig;
    this.clientFactory =
      clientFactory ??
      ((apiKey: string) => new GoogleGenAI({ apiKey }) as unknown as GenAiClientLike);
  }

  public async generateTurn(request: ProviderTurnRequest): Promise<ProviderTurnResponse> {
    const config = this.getConfig();
    const apiKey = config.apiKey.trim();
    if (!apiKey) {
      throw new HostAiAdapterError(
        'API_KEY_MISSING',
        'Gemini API key is required for LIVE mode.',
        'gemini'
      );
    }

    const model = config.model.trim() || DEFAULT_GEMINI_MODEL;
    const client = this.clientFactory(apiKey);

    const contents: Content[] = [];
    for (const msg of request.messages) {
      if (msg.role === 'user') {
        contents.push({ role: 'user', parts: [{ text: msg.text }] });
      } else if (msg.role === 'assistant') {
        if (msg.opaqueProviderMessage) {
          contents.push(msg.opaqueProviderMessage as Content);
        } else {
          const parts: Part[] = [];
          if (msg.text) parts.push({ text: msg.text });
          for (const tc of msg.toolCalls) {
            parts.push({ functionCall: { name: tc.name, args: tc.args } });
          }
          contents.push({ role: 'model', parts });
        }
      } else if (msg.role === 'tool_results') {
        contents.push({
          role: 'user',
          parts: msg.results.map((r) => ({
            functionResponse: {
              name: r.name,
              response: { result: r.result },
            },
          })),
        });
      }
    }

    let response: GenAiGenerateContentResponseLike;
    try {
      response = await client.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: request.systemPrompt,
          tools: [{ functionDeclarations: toGeminiFunctionDeclarations(request.tools) }],
          thinkingConfig: {
            includeThoughts: true,
            thinkingLevel: mapThinkingLevel(config.thinkingLevel),
          },
        },
      });
    } catch (err) {
      throw classifyHostAiError(err, 'gemini');
    }

    const modelContent = response.candidates?.[0]?.content;
    if (!modelContent || !modelContent.parts || modelContent.parts.length === 0) {
      throw new HostAiAdapterError('EMPTY_RESPONSE', 'Gemini returned no content parts.', 'gemini');
    }

    const turnThoughts: string[] = [];
    const toolCalls: HostAiToolCall[] = [];
    const textOutputs: string[] = [];

    for (const part of modelContent.parts) {
      if (part.thought && part.text) {
        turnThoughts.push(part.text);
      } else if (part.functionCall && part.functionCall.name) {
        toolCalls.push({
          id: nextCoreId('gcall'),
          name: part.functionCall.name,
          args: (part.functionCall.args as Record<string, unknown>) ?? {},
        });
      } else if (part.text) {
        textOutputs.push(part.text);
      }
    }

    // CRITICAL: Preserve raw model Content verbatim (including thoughtSignature on every part)
    const opaqueProviderMessage: Content = {
      role: modelContent.role ?? 'model',
      parts: modelContent.parts.map((p) => ({ ...p })),
    };

    return {
      text: textOutputs.join(' ').trim(),
      thoughtText: turnThoughts.join('\n'),
      toolCalls,
      thoughtsTokenCount: response.usageMetadata?.thoughtsTokenCount,
      opaqueProviderMessage,
      modelLabel: `${model} (${config.thinkingLevel})`,
    };
  }
}
