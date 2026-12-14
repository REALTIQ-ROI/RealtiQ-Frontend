import Swal from 'sweetalert2';

const brand = {
  confirmButtonColor: '#173d32',
  cancelButtonColor: '#64748b',
  buttonsStyling: true,
  heightAuto: false,
  customClass: { popup: 'rounded-2xl' },
} as const;

export const confirmAction = async (message: string, confirmButtonText = 'Continue', title = 'Please confirm'): Promise<boolean> => {
  const result = await Swal.fire({
    ...brand,
    title,
    text: message,
    icon: 'question',
    showCancelButton: true,
    showCloseButton: true,
    focusCancel: true,
    confirmButtonText,
    cancelButtonText: 'Go back',
  });
  return result.isConfirmed;
};

export const promptText = async (options: { title: string; label: string; initialValue?: string; confirmButtonText?: string; required?: boolean }): Promise<string | null> => {
  const result = await Swal.fire<string>({
    ...brand,
    title: options.title,
    input: 'text',
    inputLabel: options.label,
    inputValue: options.initialValue ?? '',
    inputAttributes: { 'aria-label': options.label },
    showCancelButton: true,
    showCloseButton: true,
    focusCancel: true,
    confirmButtonText: options.confirmButtonText ?? 'Continue',
    cancelButtonText: 'Go back',
    inputValidator: options.required ? (value) => value.trim() ? undefined : 'Enter a reason to continue.' : undefined,
  });
  return result.isConfirmed ? (result.value ?? '').trim() : null;
};
