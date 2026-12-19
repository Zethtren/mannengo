import type { AiProviderId } from '../../shared/types';
import type { AiAdapter } from '../connector';
import { anthropic } from './anthropic';
import { gemini } from './gemini';
import { openai } from './openai';
import { openaiCompatible } from './openaiCompatible';

export const ADAPTERS: Record<AiProviderId, AiAdapter> = {
  gemini,
  openai,
  anthropic,
  'openai-compatible': openaiCompatible,
};
