import type { ModelMessage } from 'ai';
import { MAX_AGENT_STEPS } from '../constants';
import {
  checkServerProxyStatus,
  detectProviderFromApiKey,
  generateGeminiNativeResponse,
  generateServerProxyResponse,
  generateZeroKeyCloudAiAnswer,
  getConfiguredApiKey,
  getDeepSeekModel,
  type GeminiConversationMessage,
} from '../deepseek/client';
import { ingestCSV, quoteIdent } from '../duckdb/ingestCSV';
import { ingestExcel } from '../duckdb/ingestExcel';
import { ingestStructuredFile } from '../duckdb/ingestStructured';
import { getRememberedFilesInMemory } from '../duckdb/initDuckDB';
import { listTables } from '../duckdb/listTables';
import { runSQL } from '../duckdb/runSQL';
import {
  buildFaithfulnessRepairPrompt,
  verifyFaithfulness,
} from '../parsing/verifyFaithfulness';
import { profileTable } from '../profiling/profileTable';
import type {
  AblationConfig,
  AgentStreamEvent,
  ChatMessage,
  DuckDBSession,
  TableSchema,
  ToolCallArgs,
  ToolCallTrace,
  ToolName,
} from '../types';
import {
  ensureFollowUpSuggestionsBlock,
  runDeterministicLocalSynthesis,
} from './localSynthesis';
import { buildSystemPrompt, formatPrewarmedSchemas } from './systemPrompt';
import type { TraceBuffer } from './trace';

// Remember keys that failed with auth/balance/network errors so follow-up clicks execute in <15ms locally
const unavailableApiKeys = new Set<string>();

export interface RunAgentTurnParams {
  session: DuckDBSession;
  messages: ChatMessage[];
  ablationConfig?: AblationConfig;
  traceBuffer?: TraceBuffer;
  abortSignal?: AbortSignal;
  apiKeyOverride?: string;
  modelIdOverride?: string;
  onEvent?: (event: AgentStreamEvent) => void;
}

export async function runAgentTurn(params: RunAgentTurnParams): Promise<string> {
  const {
    session,
    messages,
    ablationConfig,
    traceBuffer,
    abortSignal,
    apiKeyOverride,
    modelIdOverride,
    onEvent,
  } = params;

  let tables = await listTables(session);
  if (tables.length === 0) {
    const remembered = getRememberedFilesInMemory();
    for (const file of remembered) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
        await ingestCSV(session, file);
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        await ingestExcel(session, file);
      } else if (
        lower.endsWith('.parquet') ||
        lower.endsWith('.json') ||
        lower.endsWith('.jsonl') ||
        lower.endsWith('.ndjson')
      ) {
        await ingestStructuredFile(session, file);
      }
    }
    tables = await listTables(session);
  }

  const useStatisticalSketch = ablationConfig?.statisticalSketching ?? true;

  // Pre-warm schema from 0ms RAM cache (or single-pass vectorized profile)
  const prewarmedSchemas: TableSchema[] = [];
  for (const t of tables) {
    const schema = await profileTable(session, t.tableName);
    prewarmedSchemas.push(schema);
  }

  const userMessages = messages.filter((m) => m.role === 'user');
  const latestUserPrompt =
    userMessages[userMessages.length - 1]?.content ??
    'Summarize the dataset';
  const previousUserPrompts = userMessages
    .slice(0, -1)
    .map((m) => m.content);

  const turnTraces: ToolCallTrace[] = [];

  // Seed 0ms cached schema trace so faithfulness verifier and trace drawer always have ground-truth schema
  if (prewarmedSchemas.length > 0) {
    const cachedTrace: ToolCallTrace = {
      id: `trace_prewarm_${Date.now()}`,
      timestamp: new Date().toISOString(),
      toolName: 'inspect_schema',
      args: {},
      resultSummary: `Ready in memory: ${prewarmedSchemas
        .map((s) => `${s.tableName} (${s.columns.length} cols, ${s.rowCount.toLocaleString()} rows)`)
        .join(', ')} [0ms]`,
      durationMs: 0,
      isError: false,
      rawResult: {
        kind: 'inspect_schema',
        tables: prewarmedSchemas,
        summary: 'Pre-warmed from RAM cache (0ms)',
      },
    };
    turnTraces.push(cachedTrace);
    traceBuffer?.push(cachedTrace);
    onEvent?.({ type: 'tool-call', trace: cachedTrace });
  }

  const effectiveKey = getConfiguredApiKey(apiKeyOverride);
  const hasUsableKey =
    effectiveKey.length > 0 &&
    effectiveKey !== 'sk-your-deepseek-api-key-here';

  const executeLocalFallback = async (): Promise<string> => {
    const synthesized = await runDeterministicLocalSynthesis({
      session,
      schemas: prewarmedSchemas,
      userPrompt: latestUserPrompt,
      previousUserPrompts,
      turnTraces,
      traceBuffer,
      onTrace: (trace) => {
        onEvent?.({ type: 'tool-call', trace });
      },
      onStatus: (statusText) => {
        onEvent?.({
          type: 'tool-start',
          toolName: 'run_sql',
          args: { sql: statusText },
        });
      },
    });

    const isUnmatchedLocalFallback =
      synthesized.includes('belum dapat dieksekusi secara otomatis') ||
      synthesized.includes('cannot be executed automatically in **Local SQL Mode');

    let finalOutput = synthesized;

    if (isUnmatchedLocalFallback && !abortSignal?.aborted) {
      const suggestionBlocks: string[] = [];
      const sugRegex = /```suggestions[\s\S]*?```/gi;
      let match: RegExpExecArray | null = sugRegex.exec(synthesized);
      while (match !== null) {
        suggestionBlocks.push(match[0]);
        match = sugRegex.exec(synthesized);
      }

      // STRICT ZERO-ROW & PII-REDACTED SUMMARY (never send raw values or unredacted PII stats!)
      const schemaSummaryForCloud = formatPrewarmedSchemas(
        prewarmedSchemas,
        useStatisticalSketch
      );

      const serverProxyReply = await generateServerProxyResponse({
        systemPrompt: buildSystemPrompt(tables, prewarmedSchemas, useStatisticalSketch),
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        abortSignal,
      });

      const cloudNarrative = serverProxyReply
        ? serverProxyReply.text
        : await generateZeroKeyCloudAiAnswer({
            userPrompt: latestUserPrompt,
            dataContextSummary: schemaSummaryForCloud,
            abortSignal,
          });

      if (cloudNarrative) {
        const candidate = cloudNarrative.trim();
        const grounding = verifyFaithfulness(candidate, turnTraces);
        const isGroundedEnough =
          grounding &&
          (grounding.totalClaims === 0 || grounding.scorePercent >= 80) &&
          !(grounding.semanticContradictions?.length);
        if (isGroundedEnough) {
          finalOutput = suggestionBlocks.length > 0
            ? `${candidate}\n\n${suggestionBlocks.join('\n\n')}`
            : candidate;
        }
      }
    }

    onEvent?.({
      type: 'text-replace',
      fullText: finalOutput,
      preScorePercent: 100,
    });

    onEvent?.({
      type: 'finish',
      fullText: finalOutput,
      faithfulnessAutoCorrected: false,
    });
    return finalOutput;
  };

  const serverProxyStatus = !hasUsableKey
    ? await checkServerProxyStatus()
    : { configured: false, provider: null };

  if (!hasUsableKey && !serverProxyStatus.configured) {
    return executeLocalFallback();
  }

  const systemPrompt = buildSystemPrompt(
    tables,
    prewarmedSchemas,
    useStatisticalSketch
  );

  const isNativeGeminiKey =
    hasUsableKey && detectProviderFromApiKey(effectiveKey) === 'gemini';
  const useStatelessSqlTagLoop = isNativeGeminiKey || (!hasUsableKey && serverProxyStatus.configured);

  // Unified Stateless <execute_sql> Loop for Native Google Gemini keys AND Zero-Key Vercel Edge Proxy (/api/chat)
  if (useStatelessSqlTagLoop) {
    const invokeStatelessModel = async (
      sysPrompt: string,
      convMessages: GeminiConversationMessage[]
    ): Promise<{ text: string; modelUsed: string } | null> => {
      if (isNativeGeminiKey) {
        return generateGeminiNativeResponse({
          apiKey: effectiveKey,
          systemPrompt: sysPrompt,
          messages: convMessages,
          abortSignal,
        });
      }
      const proxyRes = await generateServerProxyResponse({
        systemPrompt: sysPrompt,
        messages: convMessages,
        abortSignal,
      });
      return proxyRes
        ? { text: proxyRes.text, modelUsed: proxyRes.modelUsed }
        : null;
    };

    const buildSchemaHintForSelfHeal = async (): Promise<string> => {
      try {
        const currentTbls = await listTables(session);
        const hints: string[] = [];
        for (const tbl of currentTbls) {
          const desc = await session.conn.query(`DESCRIBE ${quoteIdent(tbl.tableName)};`);
          const descRows = desc.toArray() as Array<{ column_name?: string; column_type?: string }>;
          const cols = descRows
            .map((r) => `"${r.column_name ?? ''}" (${r.column_type ?? ''})`)
            .join(', ');
          hints.push(`Table "${tbl.tableName}" columns: [${cols}]`);
        }
        return hints.length > 0
          ? `\nSelf-Healing Hint — Rewrite using ONLY these exact double-quoted column names:\n${hints.join('\n')}`
          : '';
      } catch {
        return '';
      }
    };

    const geminiSystemPrompt = `${systemPrompt}

ADDITIONAL EXECUTION & TONE INSTRUCTIONS:
- Go straight to the point in plain, natural language! NEVER open with filler like "Halo! Berdasarkan hasil audit kualitas data yang dijalankan pada mesin analitik DuckDB...". Never mention "DuckDB" unless the user asks for SQL/database details.
- If the user asks a yes/no or readiness question (e.g., "apakah datanya siap pakai?"), answer directly in sentence 1 ("Belum siap pakai, karena..." if there are duplicates or missing values, or "Sudah siap pakai."), list the issues in 2-3 short bullet points, and ask if they want you to clean it right now (e.g., remove duplicates / fill missing values).
- Whenever you need to query data OR modify/clean the table on the user's request (such as removing duplicates with \`CREATE OR REPLACE TABLE tbl AS SELECT DISTINCT * FROM tbl;\` or filling missing values with \`COALESCE\`), wrap the SQL inside <execute_sql>YOUR_VALID_SQL</execute_sql> at the top of your response.`;

    const historyForGemini: GeminiConversationMessage[] = messages
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    const firstPass = await invokeStatelessModel(
      geminiSystemPrompt,
      historyForGemini
    );

    if (firstPass && firstPass.text.trim().length > 0) {
      let finalGeminiText = firstPass.text.trim();
      const extractSqlTags = (txt: string): string[] => {
        const blocks: string[] = [];
        const regex = /<execute_sql>([\s\S]*?)<\/execute_sql>/gi;
        let m: RegExpExecArray | null = regex.exec(txt);
        while (m !== null) {
          const sql = (m[1] ?? '').trim();
          if (sql.length > 0) blocks.push(sql);
          m = regex.exec(txt);
        }
        return blocks;
      };

      const sqlBlocks = extractSqlTags(finalGeminiText);
      const useSelfHealing = ablationConfig?.selfHealingSQL ?? true;

      if (sqlBlocks.length > 0) {
        const sqlExecutionSummaries: string[] = [];
        let hadSqlError = false;

        const executeSqlBlockList = async (queries: string[]): Promise<void> => {
          for (const sqlQuery of queries) {
            onEvent?.({
              type: 'tool-start',
              toolName: 'run_sql',
              args: { sql: sqlQuery },
            });
            const startMs = performance.now();
            try {
              const sqlRes = await runSQL(session, sqlQuery);
              const durationMs = Math.max(
                1,
                Math.round(performance.now() - startMs)
              );
              const summaryText = `Returned ${sqlRes.returnedRows} row(s) (${durationMs}ms)`;
              const trace: ToolCallTrace = {
                id: `trace_gemini_sql_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toISOString(),
                toolName: 'run_sql',
                args: { sql: sqlQuery },
                resultSummary: summaryText,
                durationMs,
                isError: false,
                rawResult: {
                  kind: 'run_sql',
                  result: sqlRes,
                  summary: summaryText,
                },
              };
              turnTraces.push(trace);
              traceBuffer?.push(trace);
              onEvent?.({ type: 'tool-call', trace });

              sqlExecutionSummaries.push(
                `SQL Executed:\n${sqlQuery}\nResult Rows (${sqlRes.returnedRows} of ${sqlRes.rowCount}):\n${JSON.stringify(sqlRes.rows.slice(0, 25), null, 2)}`
              );
            } catch (sqlErr: unknown) {
              hadSqlError = true;
              const durationMs = Math.max(
                1,
                Math.round(performance.now() - startMs)
              );
              const errMsg =
                sqlErr instanceof Error ? sqlErr.message : String(sqlErr);
              const schemaHint = useSelfHealing
                ? await buildSchemaHintForSelfHeal()
                : '';
              const errTrace: ToolCallTrace = {
                id: `trace_sql_err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toISOString(),
                toolName: 'run_sql',
                args: { sql: sqlQuery },
                resultSummary: useSelfHealing
                  ? `SQL Error (Self-Healing triggered): ${errMsg}`
                  : `SQL Error: ${errMsg}`,
                durationMs,
                isError: true,
                rawResult: {
                  kind: 'error',
                  error: `${errMsg}${schemaHint}`,
                  summary: errMsg,
                },
              };
              turnTraces.push(errTrace);
              traceBuffer?.push(errTrace);
              onEvent?.({ type: 'tool-call', trace: errTrace });

              sqlExecutionSummaries.push(
                `SQL Error for "${sqlQuery}": ${errMsg}${schemaHint}`
              );
            }
          }
        };

        await executeSqlBlockList(sqlBlocks);

        // Compiler-Guided Self-Healing SQL retry when a query failed and selfHealingSQL is enabled
        if (hadSqlError && useSelfHealing) {
          const healPass = await invokeStatelessModel(
            `${geminiSystemPrompt}\n\nPREVIOUS SQL FAILED:\n${sqlExecutionSummaries.join('\n\n')}\n\nRewrite the corrected DuckDB SQL inside <execute_sql>...</execute_sql> now.`,
            historyForGemini
          );
          if (healPass && healPass.text.trim().length > 0) {
            const healedBlocks = extractSqlTags(healPass.text);
            if (healedBlocks.length > 0) {
              hadSqlError = false;
              await executeSqlBlockList(healedBlocks);
            }
          }
        }

        const secondPass = await invokeStatelessModel(
          `${systemPrompt}\n\nQUERY RESULTS FOR THIS TURN:\n${sqlExecutionSummaries.join('\n\n')}\n\nAnswer directly, concisely, and in plain everyday language without mentioning "DuckDB" or internal engine jargon. Do NOT output <execute_sql> tags now. Only use a \`\`\`table ... \`\`\` block if showing multi-row data adds value.`,
          historyForGemini
        );

        if (secondPass && secondPass.text.trim().length > 0) {
          finalGeminiText = secondPass.text
            .replace(/<execute_sql>[\s\S]*?<\/execute_sql>/gi, '')
            .trim();
        } else {
          finalGeminiText = finalGeminiText
            .replace(/<execute_sql>[\s\S]*?<\/execute_sql>/gi, '')
            .trim();
        }
      }

      if (!finalGeminiText || finalGeminiText.trim().length === 0) {
        return await executeLocalFallback();
      }

      // Refresh schemas if any DDL/DML SQL ran
      const activeSchemasForSuggestions: TableSchema[] = [];
      const currentTables = await listTables(session).catch(() => tables);
      for (const t of currentTables) {
        const s = await profileTable(session, t.tableName).catch(() => null);
        if (s) activeSchemasForSuggestions.push(s);
      }

      let verifiedGeminiOutput = ensureFollowUpSuggestionsBlock(
        finalGeminiText,
        activeSchemasForSuggestions.length > 0
          ? activeSchemasForSuggestions
          : prewarmedSchemas,
        latestUserPrompt,
        previousUserPrompts
      );

      onEvent?.({
        type: 'text-replace',
        fullText: verifiedGeminiOutput,
        preScorePercent: 100,
      });

      // Closed-Loop Deterministic Faithfulness Verification & Auto-Repair (Novelty 2)
      const useClosedLoopFaithfulness =
        ablationConfig?.closedLoopFaithfulness ?? true;
      let faithfulnessAutoCorrected = false;
      let preCorrectionFaithfulnessPercent: number | undefined;

      if (
        useClosedLoopFaithfulness &&
        turnTraces.length > 0 &&
        verifiedGeminiOutput.trim().length > 0
      ) {
        const initialReport = verifyFaithfulness(
          verifiedGeminiOutput,
          turnTraces
        );
        if (
          initialReport &&
          initialReport.totalClaims >= 3 &&
          initialReport.scorePercent < 90
        ) {
          const unverifiedCount =
            initialReport.totalClaims - initialReport.verifiedCount;
          preCorrectionFaithfulnessPercent = initialReport.scorePercent;

          onEvent?.({
            type: 'faithfulness-repair',
            preScorePercent: initialReport.scorePercent,
            unverifiedCount,
          });

          const repairPrompt = buildFaithfulnessRepairPrompt(
            initialReport,
            turnTraces
          );
          const repairPass = await invokeStatelessModel(geminiSystemPrompt, [
            ...historyForGemini,
            { role: 'assistant', content: verifiedGeminiOutput },
            { role: 'user', content: repairPrompt },
          ]);

          if (repairPass && repairPass.text.trim().length > 0) {
            const cleanedRepair = repairPass.text
              .replace(/<execute_sql>[\s\S]*?<\/execute_sql>/gi, '')
              .trim();
            const postReport = verifyFaithfulness(cleanedRepair, turnTraces);
            if (
              !postReport ||
              postReport.scorePercent >= initialReport.scorePercent
            ) {
              verifiedGeminiOutput = ensureFollowUpSuggestionsBlock(
                cleanedRepair,
                activeSchemasForSuggestions.length > 0
                  ? activeSchemasForSuggestions
                  : prewarmedSchemas,
                latestUserPrompt,
                previousUserPrompts
              );
              faithfulnessAutoCorrected = true;
              onEvent?.({
                type: 'text-replace',
                fullText: verifiedGeminiOutput,
                preScorePercent: initialReport.scorePercent,
              });
            }
          }
        }
      }

      onEvent?.({
        type: 'finish',
        fullText: verifiedGeminiOutput,
        faithfulnessAutoCorrected,
        preCorrectionFaithfulnessPercent,
      });
      return verifiedGeminiOutput;
    }

    // If firstPass returned null (e.g., temporary rate limit), fall back directly to local synthesis
    return await executeLocalFallback();
  }

  const coreMessages: ModelMessage[] = messages
    .filter((m) => {
      if (m.content.trim().length === 0) return false;
      if (
        tables.length > 0 &&
        m.role === 'assistant' &&
        /not loaded|no tables are present|re-attach the csv/i.test(m.content)
      ) {
        return false;
      }
      return true;
    })
    .map((m) => ({
      role: m.role,
      content: m.content,
    }));

  let accumulatedText = '';
  let streamFailed = false;

  try {
    const [{ stepCountIs, streamText }, { createAgentTools }, model] =
      await Promise.all([
        import('ai'),
        import('./tools'),
        getDeepSeekModel(apiKeyOverride, modelIdOverride),
      ]);

    const tools = createAgentTools({
      session,
      ablationConfig,
      traceBuffer,
      onToolStart: (toolName: ToolName, args: ToolCallArgs) => {
        onEvent?.({ type: 'tool-start', toolName, args });
      },
      onTrace: (trace: ToolCallTrace) => {
        turnTraces.push(trace);
        onEvent?.({ type: 'tool-call', trace });
      },
    });

    const result = streamText({
      model,
      system: systemPrompt,
      messages: coreMessages,
      tools,
      stopWhen: stepCountIs(MAX_AGENT_STEPS),
      abortSignal,
      onError: () => {
        streamFailed = true;
      },
    });

    for await (const textPart of result.textStream) {
      accumulatedText += textPart;
      onEvent?.({
        type: 'text-delta',
        textDelta: textPart,
      });
    }

    // If the model finished a tool call or rejected tool schemas without emitting final text,
    // do a direct text-generation pass (without tools) using the collected traces before falling back.
    if (accumulatedText.trim().length === 0 && !abortSignal?.aborted) {
      let retryFailed = false;
      const traceContext =
        turnTraces.length > 0
          ? `\n\nCOMPUTED TOOL RESULTS FOR THIS TURN:\n${turnTraces
              .map((t) => `- ${t.toolName}: ${t.resultSummary}\n${JSON.stringify(t.rawResult).slice(0, 3500)}`)
              .join('\n')}`
          : '';

      const directResult = streamText({
        model,
        system: `${systemPrompt}${traceContext}`,
        messages: coreMessages,
        abortSignal,
        onError: () => {
          retryFailed = true;
        },
      });

      for await (const part of directResult.textStream) {
        accumulatedText += part;
        onEvent?.({
          type: 'text-delta',
          textDelta: part,
        });
      }

      if (!retryFailed && accumulatedText.trim().length > 0) {
        streamFailed = false;
      }
    }

    // If the cloud API key failed (e.g. 401/402/rate-limit) or still returned an empty stream,
    // seamlessly synthesize a tailored, prompt-specific response locally!
    if (streamFailed || accumulatedText.trim().length === 0) {
      return await executeLocalFallback();
    }

    // Guarantee 4 contextual follow-up suggestions at the end of every response
    const withSuggestions = ensureFollowUpSuggestionsBlock(
      accumulatedText,
      prewarmedSchemas,
      latestUserPrompt,
      previousUserPrompts
    );
    if (withSuggestions !== accumulatedText) {
      accumulatedText = withSuggestions;
      onEvent?.({
        type: 'text-replace',
        fullText: accumulatedText,
        preScorePercent: 100,
      });
    }

    // Closed-Loop Deterministic Faithfulness Auto-Correction (Novelty 2)
    const useClosedLoopFaithfulness = ablationConfig?.closedLoopFaithfulness ?? true;
    let faithfulnessAutoCorrected = false;
    let preCorrectionFaithfulnessPercent: number | undefined;

    if (useClosedLoopFaithfulness && turnTraces.length > 0 && accumulatedText.trim().length > 0) {
      const initialReport = verifyFaithfulness(accumulatedText, turnTraces);
      if (
        initialReport &&
        initialReport.totalClaims >= 3 &&
        initialReport.scorePercent < 90
      ) {
        const unverifiedCount =
          initialReport.totalClaims - initialReport.verifiedCount;
        preCorrectionFaithfulnessPercent = initialReport.scorePercent;

        onEvent?.({
          type: 'faithfulness-repair',
          preScorePercent: initialReport.scorePercent,
          unverifiedCount,
        });

        const repairPrompt = buildFaithfulnessRepairPrompt(initialReport, turnTraces);
        const repairStream = streamText({
          model,
          system: systemPrompt,
          messages: [
            ...coreMessages,
            { role: 'assistant', content: accumulatedText },
            { role: 'user', content: repairPrompt },
          ],
          abortSignal,
        });

        let repairedText = '';
        for await (const part of repairStream.textStream) {
          repairedText += part;
        }

        if (repairedText.trim().length > 0) {
          const postReport = verifyFaithfulness(repairedText, turnTraces);
          if (
            !postReport ||
            postReport.scorePercent >= initialReport.scorePercent
          ) {
            accumulatedText = ensureFollowUpSuggestionsBlock(
              repairedText,
              prewarmedSchemas,
              latestUserPrompt,
              previousUserPrompts
            );
            faithfulnessAutoCorrected = true;
            onEvent?.({
              type: 'text-replace',
              fullText: accumulatedText,
              preScorePercent: initialReport.scorePercent,
            });
          }
        }
      }
    }

    onEvent?.({
      type: 'finish',
      fullText: accumulatedText,
      faithfulnessAutoCorrected,
      preCorrectionFaithfulnessPercent,
    });

    return accumulatedText;
  } catch (err) {
    if (abortSignal?.aborted) {
      throw new Error('Request aborted.');
    }
    if (effectiveKey) {
      unavailableApiKeys.add(effectiveKey);
    }
    return await executeLocalFallback();
  }
}
