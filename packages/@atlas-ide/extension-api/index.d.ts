/** Public Atlas Extension API v1. All privileged operations are brokered by Atlas. */
export interface Disposable { dispose(): void }
export interface AtlasView {
  type?: 'text' | 'markdown' | 'list' | 'group' | 'button' | 'input';
  id?: string; inputType?: 'text' | 'password'; args?: unknown[];
  text?: string; label?: string; title?: string; command?: string; value?: string;
  children?: AtlasView[]; items?: string[];
}
export interface AtlasExtensionContext {
  readonly atlas: AtlasApi;
  readonly subscriptions: Disposable[];
  readonly extensionPath: string;
  asAbsolutePath(relativePath: string): string;
}
export interface AtlasApi {
  readonly extension: { readonly id: string; readonly version: string };
  events: { on(event: 'applicationStartup'|'workspaceOpened'|'fileOpened'|'languageDetected'|'commandExecuted'|'panelRequested', handler: (event: { value?: string }) => void | Promise<void>): Disposable };
  commands: { register(id: string, title: string, handler: (...args: unknown[]) => unknown | Promise<unknown>): Disposable; execute(id: string, ...args: unknown[]): Promise<unknown> };
  window: { registerView(view: { id: string; title: string; location?: 'sidebar'|'editor'|'inspector'|'bottom'; icon?: string }, render: () => AtlasView | Promise<AtlasView>): Disposable; showMessage(message: string, level?: 'info'|'warning'|'error'): Promise<{ logged: boolean }> };
  views: { register(view: { id: string; title: string; description?: string }, render: () => AtlasView | Promise<AtlasView>): Disposable };
  toolbar: { register(item: { id: string; title: string; command: string; icon?: string }): Disposable };
  editor: { registerAction(item: { id: string; title: string; command: string }): Disposable };
  menus: { register(item: { id?: string; menu: string; command: string; title?: string }): Disposable };
  statusBar: { register(item: { id: string; text: string; command?: string }): Disposable };
  themes: { register(theme: { id: string; label: string; colors: Record<string, string> }): Disposable };
  workspace: { getRoot(): Promise<string>; readDirectory(path?: string): Promise<Array<{ name: string; type: "directory"|"file"|"other" }>>; readFile(path: string): Promise<string>; writeFile(path: string, content: string): Promise<{ written: boolean }> };
  languages: {
    register(language: { id: string; extensions?: string[]; aliases?: string[] }): Disposable;
    registerCompletionProvider(language: string, provider: { id?: string; provideCompletionItems(context: { prefix: string; position: number; line: number; column: number; text?: string }): unknown[] | Promise<unknown[]> }): Disposable;
    registerHoverProvider(language: string, provider: { id?: string; provideHover(context: { word: string; prefix: string; position: number; line: number; column: number; text?: string }): unknown | Promise<unknown> }): Disposable;
  };
  network: { request(options: { url: string; method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; body: string }> };
  configuration: { get(key?: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> };
  storage: { get<T = unknown>(key: string): Promise<T | null>; set(key: string, value: unknown): Promise<unknown>; delete(key: string): Promise<boolean> };
  secrets: { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<boolean>; delete(key: string): Promise<boolean> };
  terminal: { run(command: string, args?: string[]): Promise<{ code: number; stdout: string; stderr: string }> };
  process: { start(command: string, args?: string[]): Promise<{ id: string; pid?: number }>; stop(id: string): Promise<{ stopped: boolean }> };
  terminalRun(command: string, args?: string[]): Promise<{ code: number; stdout: string; stderr: string }>;
  ai: { registerProvider(provider: { id: string; name: string; chat(payload: { prompt: string; context?: string }): unknown | Promise<unknown> }): Disposable; registerAgent(agent: Record<string, unknown>): Disposable };
  log: { info(message: string): void; warn(message: string): void; error(message: string): void };
}
export declare const events: AtlasApi['events'];
export declare const commands: AtlasApi['commands'];
export declare const window: AtlasApi['window'];
export declare const workspace: AtlasApi['workspace'];
export declare const languages: AtlasApi['languages'];
export type ExtensionContext = AtlasExtensionContext;
export declare function activate(context: AtlasExtensionContext): void | (() => void) | Promise<void | (() => void)>;
export declare function deactivate(): void | Promise<void>;
