import type { AiAdapter } from '../connector';
import { chatComplete } from './openaiCompatible';

const supportsAudio = (model: string) => model.toLowerCase().includes('audio');

export const openai: AiAdapter = {
  id: 'openai',
  label: 'OpenAI',
  defaultBaseUrl: 'https://api.openai.com',
  // verified 2026-12-19 from https://developers.openai.com/api/docs/models ("most efficient model for focused, high-volume tasks")
  defaultModel: 'gpt-6-luna',
  supportsAudio,
  complete: (cfg, prompt, signal) => chatComplete(cfg, prompt, signal, supportsAudio(cfg.model)),
};
