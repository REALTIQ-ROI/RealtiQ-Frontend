import api from '../lib/axios';

export interface TitleUploadContract {
  currentProfile: { id: string; kind: string; structure: string };
  stagedUpload: {
    available: boolean;
    blockingReasons: string[];
    requiresStepUp: boolean;
    authenticatorEnabled: boolean;
    file: { field: string; maxBytes: number; allowedMimeTypes: string[] };
    stagingExpiresAfterSeconds: number;
    documentTypes: { key: string; label: string }[];
    accessPolicy: { default: string; allowedModes: string[] };
    privateStorage: { configured: boolean; connectivityChecked: boolean };
  };
}
export interface TitleAsset {
  assetId: string;
  mimeType: string;
  originalFileName: string;
  fileSizeBytes: number;
  expiresAt: string;
  contentValidation?: { state: string; validatedAt?: string | null };
}

const scoped = (profileId: string) => ({ headers: { 'X-Profile-ID': profileId, 'Cache-Control': 'no-store' } });
export const titleUploadService = {
  async contract(profileId: string) {
    return (await api.get<TitleUploadContract>('/documents/title-upload-contract', scoped(profileId))).data;
  },
  async assets(profileId: string) {
    return (await api.get<{ assets: TitleAsset[]; truncated: boolean }>('/documents/title-assets', scoped(profileId))).data;
  },
  async stage(file: File, digest: string, challengeId: string, profileId: string) {
    const form = new FormData();
    form.append('file', file);
    form.append('__stepUpFileSha256', digest);
    return (await api.post<{ titleDocumentAsset: TitleAsset }>('/documents/title-asset-upload', form, {
      headers: { 'X-Profile-ID': profileId, 'X-Step-Up-Challenge': challengeId },
    })).data.titleDocumentAsset;
  },
  async attach(body: object, challengeId: string, profileId: string) {
    return (await api.post<import('./documentService').TitleDocumentUploadResponse>('/documents', body, {
      headers: { 'X-Profile-ID': profileId, 'X-Step-Up-Challenge': challengeId },
    })).data;
  },
};
