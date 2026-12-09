import type { ToolName } from './types';

export const MAX_SQL_ROWS = 200;

export const DEFAULT_SAMPLE_ROWS = 5;

export const COLUMN_SAMPLE_VALUES = 5;

export type DeepSeekModelOptionId = 'deepseek-v4-flash' | 'deepseek-v4-pro';

export interface DeepSeekModelOption {
  id: DeepSeekModelOptionId;
  label: string;
  badge: string;
}

export const DEEPSEEK_MODELS: DeepSeekModelOption[] = [
  {
    id: 'deepseek-v4-flash',
    label: 'DeepSeek V4 Flash',
    badge: 'Fast',
  },
  {
    id: 'deepseek-v4-pro',
    label: 'DeepSeek V4 Pro',
    badge: 'Reasoning',
  },
];

export const DEEPSEEK_MODEL_ID: DeepSeekModelOptionId = 'deepseek-v4-pro';

export const STORAGE_KEYS = {
  API_KEY: 'data_agent_deepseek_api_key',
  MODEL_ID: 'data_agent_deepseek_model',
  SESSION_SNAPSHOT: 'tabula_session_snapshot_v1',
} as const;

export const MAX_AGENT_STEPS = 8;

export const TOOL_NAMES: Record<'INSPECT_SCHEMA' | 'RUN_SQL', ToolName> = {
  INSPECT_SCHEMA: 'inspect_schema',
  RUN_SQL: 'run_sql',
};
