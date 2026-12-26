// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { JSONRPC_ERROR_CODES, makeError } from './protocol.js';
import type { AtriumMcpServer } from './server.js';

export interface StdioTransportOptions {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  errorOutput?: NodeJS.WritableStream;
  verbose?: boolean;
}

/**
 * Attaches newline-delimited UTF-8 JSON-RPC 2.0 stdio transport (MCP standard).
 * - Never emits Content-Length headers.
 * - Writes strictly valid JSON-RPC response lines to `output` (`stdout`).
 * - Writes optional diagnostics exclusively to `errorOutput` (`stderr`).
 * - Emits zero output for JSON-RPC notifications (no `id`).
 */
export function attachStdioTransport(
  server: AtriumMcpServer,
  options: StdioTransportOptions = {}
): { close: () => void } {
  const input: NodeJS.ReadableStream = options.input ?? process.stdin;
  const output: NodeJS.WritableStream = options.output ?? process.stdout;
  const errorOutput: NodeJS.WritableStream = options.errorOutput ?? process.stderr;
  const verbose = Boolean(options.verbose);

  let buffer = '';
  let closed = false;

  const logErr = (msg: string) => {
    if (verbose) {
      errorOutput.write(`[atrium-mcp-server] ${msg}\n`);
    }
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.trim().length === 0) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      logErr(`JSON parse error: ${detail}`);
      const errResp = makeError(
        null,
        JSONRPC_ERROR_CODES.PARSE_ERROR,
        `Parse error: ${detail}`
      );
      output.write(JSON.stringify(errResp) + '\n');
      return;
    }

    const response = server.handleMessage(parsed);
    if (response !== null) {
      output.write(JSON.stringify(response) + '\n');
    }
  };

  const onData = (chunk: string | Buffer) => {
    if (closed) return;
    buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let newlineIdx = buffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);
      processLine(line);
      newlineIdx = buffer.indexOf('\n');
    }
  };

  const onEnd = () => {
    if (closed) return;
    if (buffer.trim().length > 0) {
      processLine(buffer);
      buffer = '';
    }
  };

  if (typeof input.setEncoding === 'function') {
    input.setEncoding('utf8');
  }
  input.on('data', onData);
  input.on('end', onEnd);
  logErr('stdio transport ready (newline-delimited JSON-RPC 2.0)');

  return {
    close() {
      if (closed) return;
      closed = true;
      input.off('data', onData);
      input.off('end', onEnd);
    },
  };
}
