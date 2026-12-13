import type { Rating } from '../domain/taxonomy.js';

export interface ProviderCapabilities {
  allowsNsfw: boolean;              // MUST match the provider's terms of service (T&S §9)
  allowsSuggestive: boolean;
  maxResolution: number;
  aspectRatios: string[];
  supportsSeed: boolean;
  supportsReferenceImage: boolean;  // platform-generated images only
  supportsNegativePrompt: boolean;
  supportsInpaint: boolean;
  async: boolean;
  costPerImageUsd: number;
}

export interface GenerateRequest {
  jobId: string;
  prompt: string;
  negativePrompt?: string;
  width: number; height: number;
  count: number;
  seed?: number | null;
  referenceImageUrl?: string;
  poseSkeleton?: Buffer;
  rating: Rating;
  timeoutMs: number;
}

export interface GenerateResult {
  status: 'succeeded' | 'failed' | 'rejected_by_provider' | 'pending';
  providerJobRef?: string;
  images?: { bytes?: Buffer; url?: string; mime: string; seed?: number }[];
  error?: { code: string; message: string; retryable: boolean };
  rawCostUsd?: number;
}

export interface ProviderConfig {
  key: string;
  config: Record<string, any>;   // non-secret (model, endpoint, workflow)
  secrets: Record<string, any>;  // decrypted credentials
  capabilities: ProviderCapabilities;
}

export interface ImageProvider {
  readonly key: string;
  capabilities(): ProviderCapabilities;
  generate(req: GenerateRequest): Promise<GenerateResult>;
  poll?(providerJobRef: string): Promise<GenerateResult>;
  healthCheck(): Promise<boolean>;
}

export type AdapterFactory = (cfg: ProviderConfig) => ImageProvider;
