export function RequiredMark({ show = true }: { show?: boolean }) {
  return show ? <span aria-hidden="true" className="ml-1 text-error">*</span> : null;
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <p id={id} className="mt-1 text-xs text-error" role="alert">{message}</p> : null;
}
