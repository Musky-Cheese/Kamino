const STORAGE_KEY = "kamino.progress.v1";

export type ProgressData = {
  completedSectors: number[];
  campaignWins: number;
  bestWave: Record<string, number>;
  bestScore: Record<string, number>;
  totalDroidKills: number;
};

const DEFAULT_PROGRESS: ProgressData = {
  completedSectors: [],
  campaignWins: 0,
  bestWave: {},
  bestScore: {},
  totalDroidKills: 0,
};

export function loadProgress(): ProgressData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESS, completedSectors: [], bestWave: {}, bestScore: {} };
    const parsed = JSON.parse(raw) as Partial<ProgressData>;
    return {
      completedSectors: Array.isArray(parsed.completedSectors) ? parsed.completedSectors : [],
      campaignWins: typeof parsed.campaignWins === "number" ? parsed.campaignWins : 0,
      bestWave: parsed.bestWave && typeof parsed.bestWave === "object" ? { ...parsed.bestWave } : {},
      bestScore: parsed.bestScore && typeof parsed.bestScore === "object" ? { ...parsed.bestScore } : {},
      totalDroidKills: typeof parsed.totalDroidKills === "number" ? parsed.totalDroidKills : 0,
    };
  } catch {
    return { ...DEFAULT_PROGRESS, completedSectors: [], bestWave: {}, bestScore: {} };
  }
}

export function saveProgress(data: ProgressData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors in private browsing.
  }
}

export function recordSectorCleared(phaseIndex: number): ProgressData {
  const data = loadProgress();
  if (!data.completedSectors.includes(phaseIndex)) {
    data.completedSectors.push(phaseIndex);
    data.completedSectors.sort((a, b) => a - b);
  }
  saveProgress(data);
  return data;
}

export function recordCampaignVictory(kills: number): ProgressData {
  const data = loadProgress();
  data.campaignWins += 1;
  data.totalDroidKills += kills;
  saveProgress(data);
  return data;
}

export function recordWaveRun(arenaId: string, wave: number, score: number, kills: number): ProgressData {
  const data = loadProgress();
  data.bestWave[arenaId] = Math.max(data.bestWave[arenaId] ?? 0, wave);
  data.bestScore[arenaId] = Math.max(data.bestScore[arenaId] ?? 0, score);
  data.totalDroidKills += kills;
  saveProgress(data);
  return data;
}

export function commendationRank(accuracy: number, kills: number, alliesLost: number, victory: boolean, wave = 0): string {
  if (wave >= 10 || (victory && accuracy >= 38 && alliesLost <= 2)) return "ARC Trooper Commendation";
  if (wave >= 6 || (victory && kills >= 45)) return "501st Legion Citation";
  if (wave >= 3 || victory) return "Republic Valor Medal";
  return "Grand Army Combat Service";
}
