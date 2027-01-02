import type { GrillContext } from '../types.js';
import { type PreferenceMutation } from '../memory/store.js';
import type { RestModeService } from '../rest/index.js';
export declare const SETTINGS_CHANNEL = "/dsh-grill-first-plus-settings";
/** Existing Connection RPC extension; this channel is never registered as an LLM tool. */
export interface BrowserPeer {
    principal: {
        kind: string;
    };
    signal?: AbortSignal;
}
export type RpcResult = {
    ok: true;
    value: unknown;
} | {
    ok: false;
    error: {
        code: string;
        message: string;
        details: object;
    };
};
export interface Connection {
    readonly browserPeer: BrowserPeer;
    rpc: {
        handle(channel: string, handler: (endpoint: string, payload: unknown, signal: AbortSignal, peer: BrowserPeer) => Promise<RpcResult>): () => Promise<void>;
    };
}
export interface Settings {
    describe(options?: {
        redactSecrets?: boolean;
    }): {
        ns: string;
        value: unknown;
        revision: number;
    }[];
    update(ns: string, patch: object, expectedRevision?: number): Promise<void>;
}
export interface WorkspaceLike {
    id: string;
    title: string;
    /** DSH <= 0.3 only. DSH >= 0.4 resolves the directory through the environment store. */
    path?: string;
    /** DSH >= 0.4: workspace's default environment; its main directory is the workspace root. */
    defaultEnvironmentId?: string;
    /** DSH <= 0.3 only. DSH >= 0.4 validates the directory with the filesystem instead. */
    status?: () => Promise<'ok' | 'missing-dir'>;
}
export interface WorkspaceRegistry {
    list(): WorkspaceLike[];
    get(id: string): WorkspaceLike | undefined;
    /** DSH >= 0.4 environment store. */
    environments?: {
        mainDirectory(id: string): string;
    };
}
export interface SettingsBridgeOptions {
    /** Exact settings namespace belonging to this plugin instance; never inferred from a client payload. */
    namespace: string | (() => string);
    projectScope?: () => 'project' | 'global';
    settings?: Settings;
    /** 休息模式控制器；由插件入口注入，设置页与输入栏开关通过 RPC 查询状态或切换休息。 */
    rest?: RestModeService;
}
export declare function validateSettingsPatch(value: unknown): Record<string, unknown>;
export declare function validateMutation(value: unknown): PreferenceMutation;
export declare function createSettingsHandler(_connection: Connection, settings: Settings, workspaces: WorkspaceRegistry, options: SettingsBridgeOptions): (endpoint: string, payload: unknown, signal: AbortSignal, peer: BrowserPeer) => Promise<RpcResult>;
/** Call inside the owning plugin entry. Cordis effects dispose the channel on reload. */
export declare function installSettingsBridge(ctx: GrillContext, options: SettingsBridgeOptions): void;
