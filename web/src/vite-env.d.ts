// Varijable okoline koje aplikacija čita (Vite ih ugrađuje pri buildu)
interface ImportMetaEnv {
  /** Adresa snimke mjerenja; zadano je live/latest.json u grani data na GitHubu */
  readonly VITE_LIVE_URL?: string
  /** Adresa REST API-ja; zadano je javni API na Fly.io, a lokalno npr. http://127.0.0.1:8000 */
  readonly VITE_API_URL?: string
}
