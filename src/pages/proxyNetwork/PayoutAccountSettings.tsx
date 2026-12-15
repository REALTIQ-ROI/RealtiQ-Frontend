import { useRef, useState, type FormEvent } from "react";
import ProxyInspectorLayout from "../../components/layout/ProxyInspectorLayout";
import ErrorState from "../../components/ui/ErrorState";
import LoadingState from "../../components/ui/LoadingState";
import PayoutBankSelector from "../../components/ui/PayoutBankSelector";
import StepUpDialog from "../../components/auth/StepUpDialog";
import { useBoundStepUp } from "../../hooks/useBoundStepUp";
import { usePayoutVerificationCooldown } from "../../hooks/usePayoutVerificationCooldown";
import { useAuth } from "../../contexts/AuthContext";
import { useProxyResource } from "../../features/proxyNetwork/useProxyResource";
import { proxyNetworkService } from "../../services/proxyNetworkService";
import type { PayoutAccountPreview } from "../../types/payoutBank";

const PayoutAccountSettingsContent = () => {
  const resource = useProxyResource(
    (signal) => proxyNetworkService.getPayoutAccount(signal),
    [],
  );
  const bankResource = useProxyResource(
    (signal) => proxyNetworkService.getPayoutBanks(signal),
    [],
  );
  const previewStepUp = useBoundStepUp<PayoutAccountPreview>();
  const { coolingDown, applyRetryAfter } = usePayoutVerificationCooldown();
  const [accountNumber, setAccountNumber] = useState("");
  const [bankCode, setBankCode] = useState("");
  const currentInput = useRef({ accountNumber: "", bankCode: "" });
  const previewInput = useRef<{ accountNumber: string; bankCode: string } | null>(null);
  const [verification, setVerification] =
    useState<PayoutAccountPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [verifiedFor, setVerifiedFor] = useState<{
    accountNumber: string;
    bankCode: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const normalizedAccountNumber = accountNumber.trim();
  const selectedBank = bankResource.data?.find((bank) => bank.code === bankCode);
  const canVerify = /^\d{10}$/.test(normalizedAccountNumber) && Boolean(selectedBank);
  const canSave =
    confirmed &&
    Boolean(verification) &&
    verifiedFor?.accountNumber === normalizedAccountNumber &&
    verifiedFor?.bankCode === bankCode;

  const resetVerification = () => {
    setVerification(null);
    setVerifiedFor(null);
    setConfirmed(false);
    previewInput.current = null;
    setMessage("");
  };

  const verifyAccount = async () => {
    if (!canVerify) {
      setMessage("Select a bank and enter a valid 10-digit account number.");
      return;
    }
    setMessage("");
    setVerification(null);
    setVerifiedFor(null);
    const body = { accountNumber: normalizedAccountNumber, bankCode };
    previewInput.current = body;
    const started = await previewStepUp.begin({
      method: "POST", path: "/api/proxy-inspectors/payout-account/verify", body,
      label: "Verify payout account name",
      execute: (challengeId, exactBody) => proxyNetworkService.verifyPayoutAccount(exactBody.accountNumber, exactBody.bankCode, challengeId),
    });
    if (!started) setMessage(previewStepUp.getError() ?? "Account verification could not start. Please try again.");
  };

  const completePreview = async (code: string) => {
    const result = await previewStepUp.complete(code);
    if (!result.ok) {
      setMessage(result.error ?? "Unable to verify this account.");
      if (result.code === "INPUT_PAYOUT_VERIFICATION_RATE_LIMITED") applyRetryAfter(result.retryAfter);
      if (result.code === "INPUT_PAYOUT_BANK_UNSUPPORTED") void bankResource.reload();
      return false;
    }
    const requested = previewInput.current;
    if (requested && requested.accountNumber === currentInput.current.accountNumber && requested.bankCode === currentInput.current.bankCode) {
      setVerification(result.value);
      setVerifiedFor(requested);
      setMessage("Review the account name, then confirm the details.");
    }
    return true;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) {
      setMessage("Verify this bank account before saving it.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      await proxyNetworkService.savePayoutAccount(
        normalizedAccountNumber,
        bankCode,
      );
      setAccountNumber("");
      setBankCode("");
      currentInput.current = { accountNumber: "", bankCode: "" };
      setVerification(null);
      setVerifiedFor(null);
      setConfirmed(false);
      setMessage("Payout account saved.");
      await resource.reload();
    } catch (raw) {
      setMessage(
        raw instanceof Error ? raw.message : "Unable to save this account.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProxyInspectorLayout title="Payout account">
      {resource.loading ? <LoadingState /> : null}
      {resource.error ? (
        <ErrorState
          message={resource.error.message}
          onRetry={() => void resource.reload()}
        />
      ) : null}
      {bankResource.loading ? <LoadingState label="Loading banks…" /> : null}
      {bankResource.error ? <ErrorState message="Banks are unavailable right now." onRetry={() => void bankResource.reload()} /> : null}
      {resource.data ? (
        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
            Verified payout account
          </p>
          <h2 className="mt-2 text-2xl font-black">{resource.data.bankName}</h2>
          <p className="mt-2">
            {resource.data.maskedAccountNumber} ·{" "}
            {resource.data.verifiedAccountName}
          </p>
          <p className="mt-2 text-xs text-secondary">
            Verified {new Date(resource.data.verifiedAt).toLocaleString()}
          </p>
        </section>
      ) : null}
      <form
        onSubmit={(e) => void submit(e)}
        autoComplete="off"
        className="mt-6 max-w-xl space-y-5 rounded-2xl bg-white p-6 shadow-sm"
      >
        <h2 className="text-xl font-black">
          {resource.data ? "Replace account" : "Configure account"}
        </h2>
        <p className="text-sm text-secondary">
          Select your bank, enter your account number, verify the account name,
          then save it as your payout destination.
        </p>
        <PayoutBankSelector banks={bankResource.data ?? []} value={bankCode} onChange={(code) => { currentInput.current = { accountNumber, bankCode: code }; setBankCode(code); resetVerification(); }} disabled={bankResource.loading || previewStepUp.busy || Boolean(previewStepUp.challenge) || saving} />
        <label className="block text-sm font-bold">
          Account number
          <input
            required
            inputMode="numeric"
            pattern="[0-9]{10}"
            maxLength={10}
            value={accountNumber}
            autoComplete="off"
            disabled={previewStepUp.busy || Boolean(previewStepUp.challenge) || saving}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, "").slice(0, 10);
              currentInput.current = { accountNumber: next, bankCode };
              setAccountNumber(next);
              resetVerification();
            }}
            className="mt-2 w-full rounded-lg bg-surface-container-low px-4 py-3 font-normal"
          />
        </label>
        <button
          type="button"
          disabled={coolingDown || !canVerify || previewStepUp.busy || Boolean(previewStepUp.challenge) || saving}
          onClick={() => void verifyAccount()}
          className="block w-full rounded-lg border border-primary px-5 py-3 font-bold text-primary disabled:opacity-50 sm:w-auto"
        >
          {previewStepUp.busy ? "Verifying…" : "Verify account"}
        </button>
        {verification ? (
          <section
            aria-label="Verified account details"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm"
          >
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
              Verified account name
            </p>
            <p className="mt-1 text-lg font-black text-on-surface">
              {verification.accountName}
            </p>
            <p className="mt-1 text-secondary">
              {verification.bankName || selectedBank?.name}
            </p>
            <p className="mt-1 text-secondary">{verification.maskedAccountNumber}</p>
            <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />I confirm these account details are correct</label>
          </section>
        ) : null}
        {message ? (
          <p role="status" className="text-sm">
            {message}
          </p>
        ) : null}
        <button
          disabled={!canSave || previewStepUp.busy || saving}
          className="block w-full rounded-lg bg-primary px-5 py-3 font-bold text-on-primary disabled:opacity-50 sm:w-auto"
        >
          {saving ? "Saving…" : "Save payout account"}
        </button>
      </form>
      <StepUpDialog challenge={previewStepUp.challenge} busy={previewStepUp.busy} error={previewStepUp.error} onCancel={previewStepUp.cancel} onSubmit={completePreview} />
    </ProxyInspectorLayout>
  );
};
const PayoutAccountSettings = () => {
  const { activeProfile } = useAuth();
  return <PayoutAccountSettingsContent key={activeProfile?.id ?? "no-profile"} />;
};
export default PayoutAccountSettings;
