import type {
  TowerState,
  DropRequest,
  DropResponse,
  LeaderboardResponse,
  HallOfFameResponse,
  MyStatsResponse,
} from '../shared/tower';

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`API error ${response.status} on ${url}`);
  }
  return (await response.json()) as T;
}

export function fetchTowerState(): Promise<TowerState> {
  return getJson<TowerState>('/api/tower/state');
}

export function dropBlock(payload: DropRequest): Promise<DropResponse> {
  return getJson<DropResponse>('/api/tower/drop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchLeaderboard(): Promise<LeaderboardResponse> {
  return getJson<LeaderboardResponse>('/api/tower/leaderboard');
}

export function fetchHallOfFame(): Promise<HallOfFameResponse> {
  return getJson<HallOfFameResponse>('/api/tower/hall-of-fame');
}

export function fetchMyStats(): Promise<MyStatsResponse> {
  return getJson<MyStatsResponse>('/api/tower/my-stats');
}
