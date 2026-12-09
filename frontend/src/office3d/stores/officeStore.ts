import { create } from 'zustand';
import type { OfficeMessage } from '../realtime/contract';
import {
  applyMessage,
  createInitialData,
  setConnection,
  type ConnectionStatus,
  type OfficeData,
} from './reducer';
import { assignRest, assignSeats, type SeatMap } from './seatAssignment';

export type CameraMode = 'iso' | 'free';
export type Panel = 'none' | 'agents' | 'risk' | 'settings' | 'soon';
export type QualitySetting = 'auto' | 'high' | 'low';

export interface Settings {
  quality: QualitySetting;
  labels: boolean;
}

export interface CameraCommand {
  kind: 'zoomIn' | 'zoomOut' | 'reset';
  nonce: number;
}

export interface FocusRequest {
  x: number;
  z: number;
  nonce: number;
}

interface SeatState {
  /** agentId → mesa (ou lugar em pé) do agente. */
  seatMap: SeatMap;
  /** agentId → lugar na sala de descanso, só para RESTING e SUSPENDED. */
  restMap: SeatMap;
}

interface UiState {
  selectedAgentId: string | null;
  cameraMode: CameraMode;
  focus: FocusRequest | null;
  cameraCommand: CameraCommand | null;
  panel: Panel;
  soonLabel: string | null;
  financeOpen: boolean;
  consoleOpen: boolean;
  menuOpen: boolean;
  settings: Settings;
}

interface Actions {
  receive: (m: OfficeMessage) => void;
  setConnection: (c: ConnectionStatus) => void;
  selectAgent: (id: string | null) => void;
  setCameraMode: (m: CameraMode) => void;
  requestFocus: (x: number, z: number) => void;
  sendCameraCommand: (kind: CameraCommand['kind']) => void;
  openPanel: (p: Panel, soonLabel?: string) => void;
  toggleFinance: () => void;
  toggleConsole: () => void;
  setMenuOpen: (open: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => void;
}

export type OfficeState = OfficeData & SeatState & UiState & Actions;

export const isAway = (state: string) => state === 'RESTING' || state === 'SUSPENDED';

const SETTINGS_KEY = 'tradeaipro.office.settings';
const DEFAULT_SETTINGS: Settings = { quality: 'auto', labels: true };

function loadSettings(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      quality: parsed.quality === 'high' || parsed.quality === 'low' ? parsed.quality : 'auto',
      labels: typeof parsed.labels === 'boolean' ? parsed.labels : true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(s: Settings) {
  try {
    globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* armazenamento indisponível: as preferências valem só nesta sessão */
  }
}

/**
 * Endereço do motor. "auto" = mesmo servidor que entregou a página (quando o motor
 * serve o escritório em http://localhost:8787).
 */
function resolveWsUrl(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  if (v === 'auto') {
    if (typeof window === 'undefined') return null;
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${window.location.host}/office`;
  }
  return v;
}

export const OFFICE_WS_URL: string | null = resolveWsUrl(import.meta.env.VITE_OFFICE_WS_URL as string | undefined);

let nonce = 0;

/** Mantém a mesma referência quando nada mudou, para não redesenhar à toa. */
function sameMap(prev: SeatMap, next: SeatMap): SeatMap {
  const a = Object.keys(prev);
  const b = Object.keys(next);
  if (a.length !== b.length) return next;
  for (const k of b) if (prev[k] !== next[k]) return next;
  return prev;
}

export const useOfficeStore = create<OfficeState>()((set) => ({
  ...createInitialData(OFFICE_WS_URL ? 'connecting' : 'unconfigured'),
  seatMap: {},
  restMap: {},
  selectedAgentId: null,
  cameraMode: 'iso',
  focus: null,
  cameraCommand: null,
  panel: 'none',
  soonLabel: null,
  financeOpen: false,
  consoleOpen: typeof window === 'undefined' || window.innerWidth >= 768,
  menuOpen: false,
  settings: loadSettings(),

  receive: (m) =>
    set((s) => {
      const next = applyMessage(s, m, Date.now());
      const selectedAgentId = s.selectedAgentId && next.agents[s.selectedAgentId] ? s.selectedAgentId : null;
      const agents = next.agentOrder.map((id) => next.agents[id]!);
      const seatMap = assignSeats(s.seatMap, agents);
      const restMap = assignRest(
        s.restMap,
        agents.filter((a) => isAway(a.state)).map((a) => a.id),
      );
      return { ...next, selectedAgentId, seatMap: sameMap(s.seatMap, seatMap), restMap: sameMap(s.restMap, restMap) };
    }),
  setConnection: (c) => set((s) => setConnection(s, c, Date.now())),
  selectAgent: (id) => set({ selectedAgentId: id }),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  requestFocus: (x, z) => set({ focus: { x, z, nonce: ++nonce } }),
  sendCameraCommand: (kind) => set({ cameraCommand: { kind, nonce: ++nonce } }),
  openPanel: (panel, soonLabel) => set((s) => ({ panel: s.panel === panel && panel !== 'soon' ? 'none' : panel, soonLabel: soonLabel ?? null })),
  toggleFinance: () => set((s) => ({ financeOpen: !s.financeOpen })),
  toggleConsole: () => set((s) => ({ consoleOpen: !s.consoleOpen })),
  setMenuOpen: (menuOpen) => set({ menuOpen }),
  updateSettings: (patch) =>
    set((s) => {
      const settings = { ...s.settings, ...patch };
      saveSettings(settings);
      return { settings };
    }),
}));
