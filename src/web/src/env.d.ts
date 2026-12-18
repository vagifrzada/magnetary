/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The server a desktop build talks to (`npm run build:desktop -w src/web`); unset in the browser build. */
  readonly VITE_SERVER_URL?: string;
}
