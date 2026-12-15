export interface PayoutBank { code: string; name: string }
export interface PayoutAccountPreview {
  bankCode: string;
  bankName: string;
  accountName: string;
  maskedAccountNumber: string;
}
