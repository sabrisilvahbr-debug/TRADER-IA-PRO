import type { OfficeEngine } from './officeEngine';

export interface Env {
  ENGINE: DurableObjectNamespace<OfficeEngine>;
  ASSETS: Fetcher;
  /** Segredo com a senha do escritório (mínimo 10 caracteres). */
  OFFICE_PASSWORD?: string;
  PAPER_INITIAL_BALANCE?: string;
}

/** Nome fixo: existe um só motor (uma só carteira PAPER). */
export const ENGINE_NAME = 'office';
