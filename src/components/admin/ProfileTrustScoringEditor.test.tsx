import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import ProfileTrustScoringEditor from './ProfileTrustScoringEditor';

function Harness() {
  const [value, setValue] = useState<Record<string, unknown>>({ roles: [] });
  return <ProfileTrustScoringEditor value={value} onChange={([key], next) => setValue((old) => ({ ...old, [key]: next }))} />;
}

describe('profile trust scoring editor', () => {
  it('requires deliberate role selection and shows only that role’s weights', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Add profile type' }));
    expect(screen.getByLabelText('Profile type')).toHaveValue('');
    await user.selectOptions(screen.getByLabelText('Profile type'), 'owner');
    expect(screen.getByLabelText('Identity')).toHaveValue(null);
    expect(screen.getByLabelText('Title Quality')).toBeInTheDocument();
    expect(screen.queryByLabelText('Handover Record')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Identity'), '40');
    expect(screen.getByRole('status')).toHaveTextContent('Weight total: 40 / 100');
    await user.selectOptions(screen.getByLabelText('Profile type'), 'buyer');
    expect(screen.getByLabelText('Identity')).toHaveValue(null);
    expect(screen.queryByLabelText('Title Quality')).not.toBeInTheDocument();
  });
});
