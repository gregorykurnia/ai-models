import source from "../../data/aa-personalitybench.json";

type PersonalityTrait = {
  key: string;
  label: string;
  definition: string;
  lower_is_better: boolean;
  source_url: string;
};

export type PersonalityIndex = {
  key: string;
  label: string;
  description: string;
  question_count: number;
  traits: PersonalityTrait[];
};

type PersonalityTraitScore = {
  percentile: number | null;
  elo: number | null;
  elo_interval: { lower: number; upper: number } | null;
};

export type PersonalityModel = {
  name: string;
  provider: string;
  identity_key: string;
  index_percentiles: Record<string, number | null>;
  traits: Record<string, PersonalityTraitScore>;
};

export type PersonalityDataset = {
  captured_at: string;
  source_url: string;
  indexes: PersonalityIndex[];
  models: PersonalityModel[];
};

export function getPersonalityDataset(): PersonalityDataset {
  return source;
}

export const formatPercentile = (value: number | null) => value === null ? "—" : String(Math.round(value));
