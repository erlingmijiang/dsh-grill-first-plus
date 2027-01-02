import type { Intensity } from '../config.js';
export declare const PROTOCOL_SECTION_NAME = "dsh-grill-first-plus:protocol";
export declare const PROTOCOL_SECTION_ORDER = 60;
export declare const PROTOCOL_CHAR_LIMIT = 900;
export interface ProtocolOptions {
    maxRounds: number;
    maxQuestionsPerRound: number;
    bypassKeywords: readonly string[];
    intensity: Intensity;
    researchMode?: 'off' | 'auto' | 'always';
}
export declare function protocolLength(text: string): number;
export declare function buildProtocolText(options: ProtocolOptions): string;
/**
 * 休息模式期间替换正常开工协议：告知 Agent 当前没有强制澄清，
 * 并抑制原有“先 grill_start / 再 grill_confirm”的规则注入。
 */
export declare function buildRestModeText(options: {
    mode: 'auto' | 'manual';
    until?: number | null;
}): string;
