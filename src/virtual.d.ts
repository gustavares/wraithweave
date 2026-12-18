declare module 'virtual:inline-models' {
  /** Base64 .glb bytes by model name in the artifact build; null otherwise (see vite.config.ts). */
  const models: Record<string, string> | null;
  export default models;
}
