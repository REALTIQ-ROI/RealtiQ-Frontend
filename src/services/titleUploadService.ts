import api from '../lib/axios';

export interface TitleUploadContract {
  currentProfile: { id: string; kind: string; structure: string };
  stagedUpload: {
    method?: 'POST';
    endpoint?: string;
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
  attachToNewProperty?: { method: 'POST'; endpoint: string; field: 'titleDocuments'; itemFields: string[] };
  attachToExistingProperty?: { method: 'PATCH'; endpoint: string; field: 'titleDocuments'; itemFields: string[]; requiresStepUp: boolean; addsDocumentsOnly: boolean };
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
};
