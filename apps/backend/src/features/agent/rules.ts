/** Regras puras de FR-005 (T008). A implementação mora em `storage/agent-rules.ts`, que o serializador usa. */
export {
  type Evaluation,
  evaluate,
  insideWindow,
  isValidTimezone,
  parseWindows,
} from '../../storage/index.js';
