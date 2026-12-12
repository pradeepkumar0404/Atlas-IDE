/** Forge Extension API v1. Contributions are data-only; privileged APIs are brokered by the host. */
export interface ForgeApi {
  readonly extension: { readonly id: string; readonly version: string };
  commands: { register(id: string, title: string, handler: (...args: unknown[]) => unknown | Promise<unknown>): { dispose(): void }; execute(id: string, ...args: unknown[]): Promise<unknown> };
  views: { register(view: { id: string; title: string; description?: string }, render: () => unknown | Promise<unknown>): { dispose(): void } };
  toolbar: { register(item: { id: string; title: string; command: string; icon?: string }): void };
  editor: { registerAction(item: { id: string; title: string; command: string }): void };
  menus: { register(item: { menu: string; command: string; title?: string }): void };
  statusBar: { register(item: { id: string; text: string; command?: string }): void };
  themes: { register(theme: { id: string; label: string; colors: Record<string, string> }): void };
  languages: {
    register(language: { id: string; extensions?: string[]; aliases?: string[] }): void;
    registerCompletionProvider(language: string, provider: { id?: string; provideCompletionItems(context: { prefix: string; position: number; line: number; column: number; text?: string }): Array<{ label: string; insertText?: string; kind?: string; detail?: string }> | Promise<Array<{ label: string; insertText?: string; kind?: string; detail?: string }>> }): { dispose(): void };
    registerHoverProvider(language: string, provider: { id?: string; provideHover(context: { word: string; prefix: string; position: number; line: number; column: number; text?: string }): string | { contents: string | string[] } | null | Promise<string | { contents: string | string[] } | null> }): { dispose(): void };
  };
  debugging: { register(debugger: Record<string, unknown>): void };
  sourceControl: { register(provider: Record<string, unknown>): void };
  terminal: { register(integration: Record<string, unknown>): void };
  ai: { registerProvider(provider: { id: string; name: string; chat(payload: { prompt: string; context?: string }): unknown | Promise<unknown> }): { dispose(): void }; registerAgent(agent: Record<string, unknown>): void };
  workspace: { getRoot(): Promise<string>; readFile(path: string): Promise<string>; writeFile(path: string, content: string): Promise<{ written: boolean }> };
  network: { request(options: { url: string; method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; body: string }> };
  configuration: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> };
  secrets: { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<boolean>; delete(key: string): Promise<boolean> };
  terminalRun(command: string, args?: string[]): Promise<{ code: number; stdout: string; stderr: string }>;
  log: { info(message: string): void; warn(message: string): void; error(message: string): void };
}
export interface ExtensionContext { forge: ForgeApi; subscriptions: { dispose(): void }[]; extensionPath: string; asAbsolutePath(path: string): string }
export declare function activate(context: ExtensionContext): void | (() => void) | Promise<void | (() => void)>;
