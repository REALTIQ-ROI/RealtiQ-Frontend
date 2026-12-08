import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import Community from './Community';

const mocks = vi.hoisted(() => ({
  auth: { isAuthenticated: false, activeProfile: null, token: null } as Record<string, unknown>,
  explorePosts: vi.fn(), sponsoredPosts: vi.fn(), featuredPosts: vi.fn(), followingFeed: vi.fn(),
  engagement: vi.fn(), postComments: vi.fn(), createComment: vi.fn(),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../components/layout/PublicLayout', () => ({ default: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('../../services/group07Service', () => ({ group07Service: mocks }));
const post = {
  id: 'featured-1', caption: 'A home in Abuja', publishedAt: '2026-01-01T00:00:00Z',
  author: { name: 'Example Developer', profileId: 'developer-1', roleLabel: 'Developer', verified: true },
  media: [{ kind: 'photo', url: '/photo-one.jpg' }, { kind: 'photo', url: '/photo-two.jpg' }],
  hashtags: [], commentsEnabled: true,
};
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { isAuthenticated: false, activeProfile: null, token: null };
  mocks.explorePosts.mockResolvedValue({ posts: [], nextCursor: null, state: 'ranked' });
  mocks.sponsoredPosts.mockResolvedValue({ posts: [] });
  mocks.featuredPosts.mockResolvedValue({ posts: [post] });
  mocks.engagement.mockResolvedValue({ liked: false, saved: false, shared: false });
  mocks.postComments.mockResolvedValue({ comments: [] });
  mocks.createComment.mockResolvedValue({});
});
describe('Community prototype interactions', () => {
  it('opens a featured post absent from the feed and lets readers browse its media', async () => {
    render(<MemoryRouter><Community /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Open post by Example Developer' }));
    const viewer = within(screen.getByRole('dialog', { name: 'Community post' }));
    expect(viewer.getByText('A home in Abuja')).toBeInTheDocument();
    fireEvent.click(viewer.getByRole('button', { name: 'Next media' }));
    expect(viewer.getByRole('img')).toHaveAttribute('src', '/photo-two.jpg');
    fireEvent.click(viewer.getByRole('button', { name: 'Close post' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('allows the first comment when an opened post has no published comments', async () => {
    mocks.auth = { isAuthenticated: true, activeProfile: { id: 'buyer-1', kind: 'buyer' }, token: 'test' };
    render(<MemoryRouter><Community /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Open post by Example Developer' }));
    const viewer = within(screen.getByRole('dialog', { name: 'Community post' }));
    fireEvent.click(viewer.getByRole('button', { name: 'Show comments' }));
    fireEvent.change(viewer.getByRole('textbox', { name: 'Write a comment' }), { target: { value: 'Is there a viewing available?' } });
    fireEvent.click(viewer.getByRole('button', { name: 'Submit' }));
    expect(mocks.createComment).toHaveBeenCalledWith('featured-1', 'Is there a viewing available?');
  });
  it('shows sign-in for Following without calling the private feed for a guest', async () => {
    render(<MemoryRouter><Community /></MemoryRouter>);
    await screen.findByRole('button', { name: 'Open post by Example Developer' });
    fireEvent.click(screen.getByRole('button', { name: 'Following' }));
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(mocks.followingFeed).not.toHaveBeenCalled();
  });
});
