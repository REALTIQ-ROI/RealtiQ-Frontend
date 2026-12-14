import Swal from 'sweetalert2';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmAction, promptText } from './appDialog';

vi.mock('sweetalert2', () => ({ default: { fire: vi.fn() } }));

describe('branded action dialogs', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requires an explicit confirmation and offers a way back', async () => {
    vi.mocked(Swal.fire).mockResolvedValueOnce({ isConfirmed: false } as never);
    expect(await confirmAction('This will remove the member.', 'Remove member', 'Remove this member?')).toBe(false);
    expect(Swal.fire).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Remove this member?', text: 'This will remove the member.',
      showCancelButton: true, showCloseButton: true, focusCancel: true,
      confirmButtonText: 'Remove member', cancelButtonText: 'Go back',
      confirmButtonColor: '#173d32',
    }));
  });

  it('returns entered text only after the user confirms', async () => {
    vi.mocked(Swal.fire).mockResolvedValueOnce({ isConfirmed: true, value: '  Reviewed evidence  ' } as never)
      .mockResolvedValueOnce({ isConfirmed: false, value: 'Not submitted' } as never);
    expect(await promptText({ title: 'Apply decision?', label: 'Reason', required: true })).toBe('Reviewed evidence');
    expect(await promptText({ title: 'Add link', label: 'Secure link' })).toBeNull();
  });
});
