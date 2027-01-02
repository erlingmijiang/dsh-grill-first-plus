import type { GrillConfig } from '../config.js';
/** 当前休息状态：供提示词、门禁、设置页与输入栏按钮读取。 */
export interface RestStatus {
    /** 当前是否处于休息：自动生效或手动生效。 */
    active: boolean;
    /** 生效原因：手动优先。 */
    reason: 'auto' | 'manual' | null;
    /** 插件总开关开启且启用了休息模式。 */
    restEnabled: boolean;
    pluginEnabled: boolean;
    /** 当前休息结束时间；未休息时为 null。 */
    until: number | null;
    /** 下一次休息状态切换时间：休息中为 until，否则为下一次自动关闭时间。 */
    nextTransition: number | null;
    /** 下一次到达恢复时间的时间。 */
    nextRecovery: number | null;
    /** 下一次自动关闭时间；自动时间表无效（关闭时间等于恢复时间）时为 null。 */
    nextAutoClose: number | null;
    /** 当前手动休息的结束时间；仅手动生效时有值。 */
    manualUntil: number | null;
    /** 自动时段当前是否生效（未被提前结束）。 */
    autoActive: boolean;
    /** 自动时段是否被手动提前结束，且抑制期未结束。 */
    autoSuppressed: boolean;
    autoSuppressedUntil: number | null;
    now: number;
}
export interface RestModeServiceOptions {
    config: () => GrillConfig;
    /** 休息状态文件；测试可省略以使用纯内存状态。 */
    stateFile?: string;
    now?: () => number;
    logger?: {
        warn(message: string): void;
    };
}
export declare class RestModeService {
    private readonly options;
    private manualUntil;
    private autoSuppressedUntil;
    private readonly now;
    constructor(options: RestModeServiceOptions);
    private get config();
    private loadState;
    private writeState;
    private updateState;
    /** 插件重新装载时：清掉已过期、或当前配置已不允许的状态；写盘失败只记录，不阻断启动。 */
    private pruneDeadState;
    /** 当前休息状态；自动时段按当前时间推导，因此恢复时间到达后自动失效。 */
    status(nowMs?: number): RestStatus;
    /** 是否处于休息模式（提示词、门禁与工具即时查询）。 */
    isResting(nowMs?: number): boolean;
    /**
     * 会话输入栏开关：
     * - 未休息 → 手动休息到下一次恢复时间；
     * - 休息中 → 提前结束；若当前处于自动时段，则把该时段抑制到恢复时间。
     */
    toggle(nowMs?: number): RestStatus;
}
