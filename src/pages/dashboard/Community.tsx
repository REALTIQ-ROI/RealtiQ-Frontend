import ProfileTrustBadge from '../../components/trust/ProfileTrustBadge';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import FilterDrawer from '../../components/ui/FilterDrawer';
import ModalPortal from '../../components/ui/ModalPortal';
import PublicLayout from '../../components/layout/PublicLayout';
import { useAuth } from '../../contexts/AuthContext';
import { documentManagerService, type ManagedDocumentDto } from '../../services/documentManagerService';
import { group07Service, type Group07PrivatePost, type Group07PublicPost } from '../../services/group07Service';

type Tab = 'feed' | 'explore' | 'following' | 'my-posts';
type Engagement = { liked: boolean; saved: boolean; shared: boolean };
const authorKinds = new Set(['owner', 'agency', 'developer', 'legal_partner', 'engineering_survey_partner', 'inspection_partner', 'valuation_partner', 'buyers_agent', 'sellers_agent']);
const operationKey = () => `social_${crypto.randomUUID().replaceAll('-', '')}`;
const safeCommunityMessage = (value: unknown, fallback: string): string => {
  if (typeof value === 'string' && value.trim()) return value;
  if (value && typeof value === 'object') {
    const message = (value as Record<string, unknown>).message;
    if (typeof message === 'string' && message.trim()) return message;
    const code = (value as Record<string, unknown>).code;
    if (code === 'FEATURE_SOCIAL_EXPLORE_POLICY_UNCONFIGURED') return 'Posts are shown from newest to oldest right now.';
  }
  return fallback;
};

export default function Community() {
  const { isAuthenticated, activeProfile, token } = useAuth();
  const [tab, setTab] = useState<Tab>('explore');
  const [createPostOpen, setCreatePostOpen] = useState(false);
  const [postEligibilityNotice, setPostEligibilityNotice] = useState('');
  const [selectedPost, setSelectedPost] = useState<Group07PublicPost | null>(null);
  const [posts, setPosts] = useState<Group07PublicPost[]>([]);
  const [myPosts, setMyPosts] = useState<Group07PrivatePost[]>([]);
  const [feedItems, setFeedItems] = useState<Array<Record<string, unknown>>>([]);
  const [featured, setFeatured] = useState<Group07PublicPost[]>([]);
  const [sponsored, setSponsored] = useState<Group07PublicPost[]>([]);
  const [feedState, setFeedState] = useState('ready');
  const [cursor, setCursor] = useState<string | null>(null);
  const [engagement, setEngagement] = useState<Record<string, Engagement>>({});
  const [comments, setComments] = useState<Record<string, Array<{ id: string; text: string; createdAt: string }>>>({});
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [caption, setCaption] = useState('');
  const [contentKind, setContentKind] = useState<'general' | 'client_story'>('general');
  const [hashtags, setHashtags] = useState('');
  const [consentDocumentId, setConsentDocumentId] = useState('');
  const [selectedServiceKey, setSelectedServiceKey] = useState('');
  const [serviceKeys, setServiceKeys] = useState<Array<{ serviceKey: string; label: string }>>([]);
  const [consents, setConsents] = useState<ManagedDocumentDto[]>([]);
  const [mediaAsset, setMediaAsset] = useState<{ id: string; state: string; kind: string } | null>(null);
  const [mediaPreview, setMediaPreview] = useState('');
  const [reportDraft, setReportDraft] = useState<Record<string, { reason: string; details: string }>>({});
  const createPostTriggerRef = useRef<HTMLButtonElement | null>(null);
  const createPostDialogRef = useRef<HTMLElement | null>(null);
  const profileRef = useRef(activeProfile?.id ?? ''); profileRef.current = activeProfile?.id ?? '';
  const isAuthorProfileKind = Boolean(activeProfile && authorKinds.has(activeProfile.kind));
  const canAuthor = Boolean(isAuthenticated && activeProfile && isAuthorProfileKind && activeProfile.status === 'active' && activeProfile.visibility === 'public');
  const postFormBusy = busyId === 'media' || busyId === 'post';

  const postingEligibilityMessage = !isAuthenticated
    ? 'Sign in, then choose an active public seller or partner profile to create posts.'
    : !activeProfile
      ? 'Choose an active public seller or partner profile from the profile menu to create posts.'
      : !isAuthorProfileKind
        ? 'Posts can be created from an owner, agency, developer, or partner profile. Switch to an eligible profile to continue.'
        : activeProfile.status !== 'active'
          ? 'This profile is not active yet. Complete the profile steps shown in your dashboard, then try again.'
          : activeProfile.visibility !== 'public'
            ? 'This profile is not public yet. In Account settings, open Active profile visibility and make it Public. If you cannot change it, ask your profile administrator.'
            : 'This profile cannot create posts right now. Choose another active public seller or partner profile, or complete any profile steps shown in your dashboard.';

  useEffect(() => {
    setPostEligibilityNotice('');
  }, [activeProfile?.id, activeProfile?.status, activeProfile?.visibility, isAuthenticated]);

  const openCreatePost = (event: MouseEvent<HTMLButtonElement>) => {
    if (!canAuthor) {
      setPostEligibilityNotice(postingEligibilityMessage);
      return;
    }
    setPostEligibilityNotice('');
    createPostTriggerRef.current = event.currentTarget;
    setTab('my-posts');
    setCreatePostOpen(true);
  };
  const closeCreatePost = () => {
    if (postFormBusy) return;
    setCreatePostOpen(false);
    window.requestAnimationFrame(() => createPostTriggerRef.current?.focus());
  };

  useEffect(() => {
    if (!createPostOpen) return;
    createPostDialogRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [createPostOpen]);

  const handleCreatePostDialogKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeCreatePost();
      return;
    }
    if (event.key !== 'Tab') return;
    const dialog = event.currentTarget;
    const focusable = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.offsetParent !== null);
    if (focusable.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const loadVersion = useRef(0);
  const load = async (reset = true) => {
    const request = ++loadVersion.current;
    setLoading(true); setError('');
    try {
      if (tab === 'feed') {
        const page = await group07Service.postFeed(reset ? null : cursor);
        if (request !== loadVersion.current) return;
        if (!Array.isArray(page.posts)) throw new Error('Community posts are unavailable in the current response.');
        setPosts((old) => reset ? page.posts : [...old, ...page.posts]); setCursor(page.nextCursor);
      } else if (tab === 'explore') {
        const [pageResult, paidResult, featuredResult] = await Promise.allSettled([group07Service.explorePosts(reset ? null : cursor), group07Service.sponsoredPosts('explore'), group07Service.featuredPosts('explore')]);
        if (request !== loadVersion.current) return;
        setFeatured(featuredResult.status === 'fulfilled' ? featuredResult.value.posts : []);
        if (pageResult.status === 'rejected') throw pageResult.reason;
        const page = pageResult.value;
        if (request !== loadVersion.current) return;
        if (!Array.isArray(page.posts)) throw new Error('Community posts are unavailable in the current response.');
        setPosts((old) => reset ? page.posts : [...old, ...page.posts]); setCursor(page.nextCursor); setFeedState(page.state);
        setSponsored(paidResult.status === 'fulfilled' && Array.isArray(paidResult.value.posts) ? paidResult.value.posts : []);
        if (page.notice && page.state !== 'newest_fallback') setError(safeCommunityMessage(page.notice, 'Some community content is temporarily unavailable.'));
        else if (paidResult.status === 'rejected') setError('Sponsored posts are temporarily unavailable. Explore posts are still shown.');
      } else if (tab === 'following') {
        if (!isAuthenticated) { setFeedItems([]); setCursor(null); return; }
        const page = await group07Service.followingFeed(reset ? null : cursor);
        if (request !== loadVersion.current) return;
        if (!Array.isArray(page.items)) throw new Error('Followed updates are unavailable in the current response.');
        setFeedItems((old) => reset ? page.items : [...old, ...page.items]); setCursor(page.nextCursor);
      } else if (tab === 'my-posts') {
        const page = await group07Service.myPosts(reset ? null : cursor);
        if (request !== loadVersion.current) return;
        setMyPosts((old) => reset ? page.posts : [...old, ...page.posts]); setCursor(page.nextCursor);
      }
    } catch (raw) { if (request === loadVersion.current) setError(safeCommunityMessage(raw, 'Community content is unavailable.')); }
    finally { if (request === loadVersion.current) setLoading(false); }
  };
  useEffect(() => { setSelectedPost(null); setPosts([]); setMyPosts([]); setFeedItems([]); setCursor(null); setEngagement({}); setSponsored([]); setFeatured([]); void load(); return () => { loadVersion.current++; }; }, [tab, activeProfile?.id, token]);
  useEffect(() => () => { if (mediaPreview) URL.revokeObjectURL(mediaPreview); }, [mediaPreview]);

  useEffect(() => {
    if (!isAuthenticated || !canAuthor || tab !== 'my-posts') return;
    let current = true;
    void Promise.all([
      documentManagerService.listDocuments({ limit: 100 }).catch(() => ({ items: [], nextCursor: null })),
      activeProfile?.kind.endsWith('_partner') || activeProfile?.kind.endsWith('_agent') ? group07Service.partnerCurrent().catch(() => null) : Promise.resolve(null),
    ]).then(([docPage, partnerWorkspace]) => {
      if (!current) return;
      const clientStoryDocs = docPage.items.filter((document) => document.documentType === 'client_story_consent' && document.state === 'signed' && document.contentHash && document.recipientProfileIds.some((recipient) => recipient !== activeProfile?.id));
      setConsents(clientStoryDocs);
      setServiceKeys(partnerWorkspace?.catalogue.map((item) => ({ serviceKey: item.serviceKey, label: item.label })) ?? []);
    });
    return () => { current = false; };
  }, [isAuthenticated, canAuthor, tab, activeProfile?.id, activeProfile?.kind]);

  useEffect(() => {
    if (!isAuthenticated || tab === 'my-posts') return;
    const missing = [...new Map([...posts, ...featured, ...sponsored, ...(selectedPost ? [selectedPost] : [])].map((post) => [post.id, post])).values()].filter((post) => !engagement[post.id]);
    let current = true;
    void Promise.all(missing.map(async (post) => [post.id, await group07Service.engagement(post.id).catch(() => null)] as const)).then((items) => {
      if (!current) return;
      setEngagement((old) => { const next = { ...old }; for (const [id, value] of items) if (value) next[id] = { liked: value.liked, saved: value.saved, shared: value.shared }; return next; });
    });
    return () => { current = false; };
  }, [isAuthenticated, posts, featured, sponsored, selectedPost, tab, activeProfile?.id]);

  const reloadComments = async (postId: string) => {
    try { const page = await group07Service.postComments(postId); setComments((old) => ({ ...old, [postId]: page.comments })); }
    catch (raw) { toast.error(raw instanceof Error ? raw.message : 'Comments are unavailable.'); }
  };
  const changeEngagement = async (post: Group07PublicPost, kind: 'like' | 'save' | 'share') => {
    if (!isAuthenticated || busyId) return;
    const current = engagement[post.id] ?? { liked: false, saved: false, shared: false };
    const next = !current[`${kind}d` as 'liked' | 'saved' | 'shared'];
    setBusyId(post.id);
    try { const response = await group07Service.setEngagement(post.id, kind, next); setEngagement((old) => ({ ...old, [post.id]: { ...(old[post.id] ?? { liked: false, saved: false, shared: false }), [`${kind}d`]: response.active } })); }
    catch (raw) { toast.error(raw instanceof Error ? raw.message : 'Unable to update this post.'); }
    finally { setBusyId(''); }
  };
  const submitComment = async (postId: string) => {
    const text = commentDraft[postId]?.trim(); if (!text || busyId) return;
    setBusyId(postId);
    try { await group07Service.createComment(postId, text); setCommentDraft((old) => ({ ...old, [postId]: '' })); toast.success('Comment submitted for moderation.'); await reloadComments(postId); }
    catch (raw) { toast.error(raw instanceof Error ? raw.message : 'Unable to submit comment.'); }
    finally { setBusyId(''); }
  };
  const reportPost = async (post: Group07PublicPost) => {
    const draft = reportDraft[post.id] ?? { reason: 'spam', details: '' };
    if (busyId) return;
    setBusyId(post.id);
    try { await group07Service.createContentReport({ subjectKind: 'post', subjectId: post.id, reason: draft.reason, ...(draft.reason === 'other' ? { details: draft.details.trim() } : {}), operationKey: operationKey() }); toast.success('Report sent to the Trust & Safety review queue.'); }
    catch (raw) { toast.error(raw instanceof Error ? raw.message : 'Unable to submit report.'); }
    finally { setBusyId(''); }
  };
  const uploadPhoto = async (file: File) => {
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaPreview(''); setMediaAsset(null); setBusyId('media');
    try {
      const form = new FormData(); form.append('file', file); form.append('kind', 'photo');
      const asset = await group07Service.uploadPostMedia(form);
      setMediaAsset({ id: asset.id, state: asset.state, kind: asset.kind });
      if (asset.state === 'ready') setMediaPreview(URL.createObjectURL(await group07Service.postMediaContent(asset.id)));
      toast.success(asset.state === 'ready' ? 'Photo content is ready.' : 'Photo uploaded and is being prepared.');
    } catch (raw) { toast.error(raw instanceof Error ? raw.message : 'Unable to upload this photo.'); }
    finally { setBusyId(''); }
  };
  const refreshMedia = async () => {
    if (!mediaAsset) return;
    try {
      const asset = await group07Service.postMedia(mediaAsset.id);
      setMediaAsset({ id: asset.id, kind: asset.kind, state: asset.state });
      if (asset.state === 'ready') { if (mediaPreview) URL.revokeObjectURL(mediaPreview); setMediaPreview(URL.createObjectURL(await group07Service.postMediaContent(asset.id))); }
      if (asset.state === 'rejected') toast.error('The uploaded content did not pass the supported format checks.');
    } catch (raw) { toast.error(raw instanceof Error ? raw.message : 'Unable to refresh photo status.'); }
  };
  const createDraft = async (event: FormEvent) => {
    event.preventDefault(); if (!caption.trim() || !mediaAsset || mediaAsset.state !== 'ready' || busyId) return;
    const words = hashtags.split(',').map((word) => word.trim().replace(/^#/, '')).filter(Boolean);
    if (contentKind === 'client_story' && !consentDocumentId) { toast.error('Choose a signed client-story consent document.'); return; }
    if (activeProfile?.kind.endsWith('_partner') || activeProfile?.kind.endsWith('_agent')) if (!selectedServiceKey) { toast.error('Choose the approved service this post relates to.'); return; }
    setBusyId('post');
    try {
      const draft = await group07Service.createPost({ caption: caption.trim(), contentKind, ...(contentKind === 'client_story' ? { clientStoryConsentDocumentId: consentDocumentId } : {}), hashtags: words, mediaIds: [mediaAsset.id], commentsEnabled: true, ...(selectedServiceKey ? { serviceKey: selectedServiceKey } : {}) });
      setMyPosts((current) => [draft, ...current]); setCaption(''); setHashtags(''); setContentKind('general'); setConsentDocumentId(''); setMediaAsset(null); setMediaPreview(''); setCreatePostOpen(false); toast.success('Post draft saved.');
      window.requestAnimationFrame(() => createPostTriggerRef.current?.focus());
    } catch (raw) { toast.error(raw instanceof Error ? raw.message : 'Unable to save the post draft.'); }
    finally { setBusyId(''); }
  };
  const submitDraft = async (post: Group07PrivatePost) => {
    if (busyId) return; setBusyId(post.id);
    try { const updated = await group07Service.submitPost(post.id, post.version); setMyPosts((old) => old.map((item) => item.id === post.id ? updated : item)); toast.success('Post submitted for independent review.'); }
    catch (raw) { toast.error(raw instanceof Error ? raw.message : 'Unable to submit this post. Refresh its current state before retrying.'); }
    finally { setBusyId(''); }
  };
  const tabOptions: Tab[] = useMemo(() => isAuthenticated ? ['explore', 'following', 'feed', ...(canAuthor ? ['my-posts' as const] : [])] : ['explore', 'following', 'feed'], [isAuthenticated, canAuthor]);

  return <PublicLayout><main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-8">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-secondary">REALTIQ</p><h1 className="mt-2 text-3xl font-black">Community</h1><p className="mt-1 text-secondary">Posts stay on REALTIQ, are moderated before publication and show paid placements separately.</p></div>{isAuthenticated ? <div className="flex flex-wrap gap-2"><button type="button" aria-disabled={!canAuthor} aria-describedby={postEligibilityNotice ? 'community-post-eligibility-notice' : undefined} title={!canAuthor ? postingEligibilityMessage : undefined} onClick={openCreatePost} className={`rounded-lg px-4 py-2 font-bold ${canAuthor ? 'bg-primary text-on-primary' : 'cursor-not-allowed border bg-surface-container-low text-secondary'}`}>Create a post</button>{canAuthor ? <Link to="/dashboard/community-tools" className="rounded-lg border bg-white px-4 py-2 font-bold">Sharing &amp; Growth</Link> : null}</div> : null}</header>
    {postEligibilityNotice ? <p id="community-post-eligibility-notice" role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{postEligibilityNotice}</p> : null}
    <nav aria-label="Community sections" className="flex flex-wrap gap-2">{tabOptions.map((option) => <button key={option} onClick={() => setTab(option)} aria-current={tab === option ? 'page' : undefined} className={`rounded-full px-4 py-2 font-bold capitalize ${tab === option ? 'bg-primary text-on-primary' : 'border bg-white'}`}>{option === 'my-posts' ? 'My posts' : option === 'feed' ? 'Latest posts' : option === 'explore' ? 'Explore' : 'Following'}</button>)}</nav>
    {error ? <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-950">{safeCommunityMessage(error, 'Community content is unavailable.')}</p> : null}
    {loading ? <p role="status">Loading posts…</p> : null}
    {!loading && tab === 'my-posts' ? <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-black">My posts</h2><p className="text-sm text-secondary">Create drafts, check their status, and send them for moderation.</p></div><button type="button" onClick={openCreatePost} className="rounded-lg bg-primary px-4 py-2 font-bold text-on-primary">Create a post</button></div>
      <div className="space-y-3">{myPosts.map((post) => <article key={post.id} className="rounded-xl border bg-white p-4"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">{safeCommunityMessage(post.caption, 'Post without a caption')}</h3><span className="rounded-full bg-surface-container-low px-3 py-1 text-sm capitalize">{post.state.replaceAll('_', ' ')}</span></div>{post.reviewReason ? <p className="mt-2 text-sm text-secondary">Review note: {safeCommunityMessage(post.reviewReason, '')}</p> : null}{post.publicationErrorCode ? <p role="alert" className="mt-2 text-sm">This content could not be prepared. Refresh the post to check its latest status.</p> : null}<div className="mt-3 flex flex-wrap gap-3">{post.state === 'draft' || post.state === 'rejected' ? <button disabled={busyId !== ''} onClick={() => void submitDraft(post)} className="rounded-lg bg-primary px-4 py-2 font-bold text-on-primary">Submit for moderation</button> : null}{post.mediaIds.length ? <span className="self-center text-sm text-secondary">{post.mediaIds.length} photo attached · private author preview</span> : null}</div></article>)}{!myPosts.length ? <p className="rounded-xl border border-dashed bg-white p-6 text-secondary">No drafts or posts yet.</p> : null}</div>
    </section> : null}
    {!loading && tab === 'explore' && featured.length > 0 ? <section aria-label="Featured by REALTIQ"><h2 className="mb-3 text-sm font-black">Featured by REALTIQ <span className="font-normal text-secondary">· posts chosen by the REALTIQ team</span></h2><div className="flex gap-4 overflow-x-auto pb-2">{featured.map((post) => <article key={post.id} className="w-64 shrink-0"><button type="button" onClick={() => setSelectedPost(post)} aria-label={`Open post by ${post.author.name}`} className="block w-full text-left overflow-hidden rounded-xl bg-surface-container-low">{post.media[0] ? <img src={post.media[0].coverUrl ?? post.media[0].url} alt={post.caption} className="h-36 w-full object-cover"/> : <p className="flex h-36 items-center p-4 text-sm">{post.caption}</p>}</button><p className="mt-2 text-xs font-bold">{post.author.name}{post.author.verified ? ' · Verified' : ''}</p></article>)}</div></section> : null}
    {!loading && tab === 'explore' ? <section>{sponsored.length ? <h2 className="mb-3 text-sm font-black">Sponsored</h2> : null}{sponsored.length ? <div className="mb-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{sponsored.map((post) => <PostCard key={`sponsored-${post.id}`} post={post} onOpen={() => setSelectedPost(post)} sponsored viewer={false} engagement={null} onEngagement={() => undefined} comments={[]} commentDraft="" setCommentDraft={() => undefined} onComments={() => undefined} onComment={() => undefined} reportDraft={{ reason: 'spam', details: '' }} setReportDraft={() => undefined} onReport={() => undefined} busy={false} />)}</div> : null}{feedState === 'newest_fallback' ? <p role="status" className="mb-3 rounded-lg bg-surface-container-low p-3 text-sm">Posts are shown from newest to oldest right now.</p> : null}<PostList onOpen={setSelectedPost} posts={posts} isAuthenticated={isAuthenticated} engagement={engagement} busyId={busyId} comments={comments} commentDraft={commentDraft} setCommentDraft={(id, value) => setCommentDraft((current) => ({ ...current, [id]: value }))} onEngagement={changeEngagement} onComments={reloadComments} onComment={submitComment} reportDraft={reportDraft} setReportDraft={(id, value) => setReportDraft((current) => ({ ...current, [id]: value }))} onReport={reportPost}/></section> : null}
    {!loading && tab === 'feed' ? <PostList layout="latest" onOpen={setSelectedPost} posts={posts} isAuthenticated={isAuthenticated} engagement={engagement} busyId={busyId} comments={comments} commentDraft={commentDraft} setCommentDraft={(id, value) => setCommentDraft((current) => ({ ...current, [id]: value }))} onEngagement={changeEngagement} onComments={reloadComments} onComment={submitComment} reportDraft={reportDraft} setReportDraft={(id, value) => setReportDraft((current) => ({ ...current, [id]: value }))} onReport={reportPost}/> : null}
    {!loading && tab === 'following' ? isAuthenticated ? <FollowingItems items={feedItems} onOpen={setSelectedPost}/> : <div className="rounded-xl border border-dashed p-8 text-center"><h2 className="text-xl font-bold">Follow your property interests</h2><p className="mt-2 text-secondary">Sign in to see updates from the professionals and projects you follow.</p><Link to="/login" className="mt-4 inline-block rounded-lg bg-primary px-5 py-3 font-bold text-on-primary">Sign in</Link></div> : null}
    {cursor && !loading && tab !== 'my-posts' ? <button onClick={() => void load(false)} className="rounded-lg border bg-white px-5 py-3 font-bold">{tab === 'following' ? 'Load older followed updates' : 'Load more'}</button> : null}

    {createPostOpen ? <ModalPortal><div className="fixed inset-0 z-[3000] flex items-center justify-center bg-black/65 p-4" role="presentation" onClick={closeCreatePost}>
      <section ref={createPostDialogRef} role="dialog" aria-modal="true" aria-labelledby="community-create-post-title" tabIndex={-1} className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6" onClick={(event) => event.stopPropagation()} onKeyDown={handleCreatePostDialogKeyDown}>
        <div className="mb-5 flex items-start justify-between gap-3"><div><h2 id="community-create-post-title" className="text-xl font-black">Create a post draft</h2><p className="mt-1 text-sm text-secondary">Upload a photo, add your caption, then send the draft for moderation.</p></div><button type="button" aria-label="Close post form" disabled={postFormBusy} onClick={closeCreatePost} className="rounded-full border px-3 py-1 text-lg disabled:opacity-50">×</button></div>
        <form onSubmit={(event) => void createDraft(event)} className="space-y-4">
          <label className="block text-sm font-bold">Photo<input className="mt-1 block w-full rounded-lg border p-3 font-normal" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" disabled={postFormBusy} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void uploadPhoto(file); event.currentTarget.value = ''; }} /></label>
          {mediaAsset ? <div className="rounded-lg bg-surface-container-low p-3"><p className="text-sm">Photo status: <strong className="capitalize">{mediaAsset.state.replaceAll('_', ' ')}</strong></p>{mediaPreview ? <img src={mediaPreview} alt="Private photo preview" className="mt-3 max-h-72 rounded-lg object-contain"/> : null}{mediaAsset.state !== 'ready' ? <button type="button" disabled={postFormBusy} onClick={() => void refreshMedia()} className="mt-2 font-bold underline disabled:opacity-50">Refresh content status</button> : null}</div> : null}
          <label className="block text-sm font-bold">Caption<textarea required rows={4} value={caption} onChange={(event) => setCaption(event.target.value)} className="mt-1 w-full rounded-lg border p-3 font-normal" placeholder="Write an on-platform caption"/></label>
          <label className="block text-sm font-bold">Hashtags, separated by commas<input value={hashtags} onChange={(event) => setHashtags(event.target.value)} className="mt-1 w-full rounded-lg border p-3 font-normal" placeholder="Property, architecture"/></label>
          <label className="block text-sm font-bold">Post type<select value={contentKind} onChange={(event) => setContentKind(event.target.value as 'general' | 'client_story')} className="mt-1 block rounded-lg border p-3 font-normal"><option value="general">General post</option><option value="client_story">Client story</option></select></label>
          {contentKind === 'client_story' ? <label className="block text-sm font-bold">Signed client consent<select required value={consentDocumentId} onChange={(event) => setConsentDocumentId(event.target.value)} className="mt-1 block w-full rounded-lg border p-3 font-normal"><option value="">Choose a current signed consent document</option>{consents.map((document) => <option key={document.id} value={document.id}>{safeCommunityMessage(document.title, 'Signed consent document')}</option>)}</select><span className="mt-1 block text-xs font-normal text-secondary">The signed document is checked again before posting. Its details are not shown publicly.</span></label> : null}
          {serviceKeys.length ? <label className="block text-sm font-bold">Partner service<select value={selectedServiceKey} onChange={(event) => setSelectedServiceKey(event.target.value)} className="mt-1 block rounded-lg border p-3 font-normal"><option value="">Choose an approved service</option>{serviceKeys.map((item) => <option key={item.serviceKey} value={item.serviceKey}>{item.label}</option>)}</select></label> : null}
          <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={postFormBusy} onClick={closeCreatePost} className="rounded-lg border px-4 py-2 font-bold disabled:opacity-50">Cancel</button><button disabled={postFormBusy || !mediaAsset || mediaAsset.state !== 'ready' || !caption.trim()} className="rounded-lg bg-primary px-5 py-3 font-bold text-on-primary disabled:opacity-50">{postFormBusy ? 'Saving…' : 'Save draft'}</button></div>
        </form>
      </section>
    </div></ModalPortal> : null}

    <FilterDrawer open={Boolean(selectedPost)} title="Community post" closeLabel="Close post" className="community-viewer" onClose={() => setSelectedPost(null)}>
      {selectedPost ? <PostCard key={selectedPost.id} post={selectedPost} viewer={isAuthenticated} engagement={engagement[selectedPost.id] ?? null} comments={comments[selectedPost.id] ?? []} commentDraft={commentDraft[selectedPost.id] ?? ''} setCommentDraft={(value) => setCommentDraft((old) => ({ ...old, [selectedPost.id]: value }))} onComments={() => void reloadComments(selectedPost.id)} onEngagement={(kind) => void changeEngagement(selectedPost, kind)} onComment={() => void submitComment(selectedPost.id)} reportDraft={reportDraft[selectedPost.id] ?? { reason: 'spam', details: '' }} setReportDraft={(value) => setReportDraft((old) => ({ ...old, [selectedPost.id]: value }))} onReport={() => void reportPost(selectedPost)} busy={busyId === selectedPost.id}/> : null}
    </FilterDrawer>
  </main></PublicLayout>;
}

function PostList({ onOpen, layout = 'grid', posts, isAuthenticated, engagement, busyId, comments, commentDraft, setCommentDraft, onEngagement, onComments, onComment, reportDraft, setReportDraft, onReport }: { onOpen: (post: Group07PublicPost) => void; layout?: 'grid' | 'latest'; posts: Group07PublicPost[]; isAuthenticated: boolean; engagement: Record<string, Engagement>; busyId: string; comments: Record<string, Array<{ id: string; text: string; createdAt: string }>>; commentDraft: Record<string, string>; setCommentDraft: (id: string, value: string) => void; onEngagement: (post: Group07PublicPost, kind: 'like' | 'save' | 'share') => void; onComments: (id: string) => void; onComment: (id: string) => void; reportDraft: Record<string, { reason: string; details: string }>; setReportDraft: (id: string, value: { reason: string; details: string }) => void; onReport: (post: Group07PublicPost) => void }) {
  if (!posts.length) return <p className="rounded-xl border border-dashed bg-white p-6 text-secondary">No published community posts are available right now.</p>;
  return <section className={layout === 'latest' ? 'community-latest' : 'community-grid'}>{posts.map((post) => <PostCard key={post.id} onOpen={() => onOpen(post)} post={post} viewer={isAuthenticated} engagement={engagement[post.id] ?? null} comments={comments[post.id] ?? []} commentDraft={commentDraft[post.id] ?? ''} setCommentDraft={(value) => setCommentDraft(post.id, value)} onComments={() => onComments(post.id)} onEngagement={(kind) => onEngagement(post, kind)} onComment={() => onComment(post.id)} reportDraft={reportDraft[post.id] ?? { reason: 'spam', details: '' }} setReportDraft={(value) => setReportDraft(post.id, value)} onReport={() => onReport(post)} busy={busyId === post.id}/>)}</section>;
}

function PostCard({ onOpen, post, sponsored = false, viewer, engagement, comments, commentDraft, setCommentDraft, onComments, onEngagement, onComment, reportDraft, setReportDraft, onReport, busy }: { onOpen?: () => void; post: Group07PublicPost; sponsored?: boolean; viewer: boolean; engagement: Engagement | null; comments: Array<{ id: string; text: string; createdAt: string }>; commentDraft: string; setCommentDraft: (value: string) => void; onComments: () => void; onEngagement: (kind: 'like' | 'save' | 'share') => void; onComment: () => void; reportDraft: { reason: string; details: string }; setReportDraft: (value: { reason: string; details: string }) => void; onReport: () => void; busy: boolean }) {
  const [mediaIndex, setMediaIndex] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const media = post.media[mediaIndex];
  return <article id={`community-post-${post.id}`} className="community-post overflow-hidden rounded-xl border border-outline-variant/20 bg-surface-container-lowest"><div className="flex flex-wrap items-center justify-between gap-3 p-4"><div><Link to={`/profiles/${encodeURIComponent(post.author.profileId ?? '')}`} className="font-black text-primary hover:underline">{safeCommunityMessage(post.author.name, 'REALTIQ member')}</Link><p className="text-xs text-secondary">{safeCommunityMessage(post.author.roleLabel, '')} · {new Date(post.publishedAt).toLocaleDateString('en-GB')}</p></div>{sponsored || post.sponsored ? <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-black">Sponsored</span> : null}{post.author.verified ? <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold">Verified</span> : null}<ProfileTrustBadge trust={post.author.trust} tier={post.author.trustTier} kind={post.author.kind ?? post.author.roleLabel} /></div>{media ? <div className="community-media relative bg-surface-container-low">{media.kind === 'short_video' || media.kind === 'walkthrough' ? <video key={media.url} controls muted playsInline poster={media.coverUrl ?? undefined} className="max-h-[34rem] w-full bg-black" src={media.url}/> : onOpen ? <button type="button" onClick={onOpen} className="block w-full" aria-label={`Open post by ${post.author.name}`}><img className="max-h-[34rem] w-full object-cover" src={media.url} alt={safeCommunityMessage(media.captionText, 'Post image')} loading="lazy" referrerPolicy="no-referrer"/></button> : <img className="max-h-[34rem] w-full object-contain" src={media.url} alt={safeCommunityMessage(media.captionText, 'Post image')} referrerPolicy="no-referrer"/>}{post.media.length > 1 ? <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between"><button type="button" aria-label="Previous media" onClick={() => setMediaIndex((index) => (index + post.media.length - 1) % post.media.length)} className="h-10 w-10 rounded-full bg-white text-black shadow">←</button><span className="rounded-full bg-black/70 px-3 py-1 text-xs text-white">{mediaIndex + 1} / {post.media.length}</span><button type="button" aria-label="Next media" onClick={() => setMediaIndex((index) => (index + 1) % post.media.length)} className="h-10 w-10 rounded-full bg-white text-black shadow">→</button></div> : null}</div> : null}<div className="space-y-4 p-4"><p className={onOpen ? 'line-clamp-4 whitespace-pre-wrap' : 'whitespace-pre-wrap'}>{safeCommunityMessage(post.caption, 'Post without a caption')}</p>{onOpen ? <button type="button" onClick={onOpen} className="text-sm font-bold text-primary underline">Open post</button> : null}{post.hashtags.length ? <p className="text-sm text-primary">{post.hashtags.map((tag) => `#${tag}`).join(' ')}</p> : null}{post.tag?.route ? <Link to={post.tag.route} className="font-bold text-primary underline">{safeCommunityMessage(post.tag.title, 'View related item')}</Link> : null}{post.sponsorship?.clickPath ? <a href={post.sponsorship.clickPath} rel="noreferrer" className="inline-block rounded-lg bg-amber-100 px-4 py-2 font-bold">Sponsored · View</a> : null}
      {viewer ? <div className="flex flex-wrap gap-2 border-t pt-3"><button disabled={busy} onClick={() => onEngagement('like')} className="rounded-lg border px-3 py-2 text-sm font-bold">{engagement?.liked ? 'Liked' : 'Like'}</button><button disabled={busy} onClick={() => onEngagement('save')} className="rounded-lg border px-3 py-2 text-sm font-bold">{engagement?.saved ? 'Saved' : 'Save'}</button><button disabled={busy} onClick={() => onEngagement('share')} className="rounded-lg border px-3 py-2 text-sm font-bold">{engagement?.shared ? 'Shared' : 'Share'}</button><button onClick={() => { setCommentsOpen(!commentsOpen); if (!commentsOpen) onComments(); }} aria-expanded={commentsOpen} className="rounded-lg border px-3 py-2 text-sm font-bold">Show comments</button></div> : null}
      {commentsOpen ? <div className="space-y-2">{comments.map((comment) => <p key={comment.id} className="rounded-lg bg-surface-container-low p-3 text-sm">{safeCommunityMessage(comment.text, '')}</p>)}{viewer && post.commentsEnabled ? <div className="flex gap-2"><input aria-label="Write a comment" maxLength={2000} value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} className="min-w-0 flex-1 rounded-lg border p-2"/><button disabled={busy || !commentDraft.trim()} onClick={onComment} className="rounded-lg bg-primary px-3 py-2 text-sm font-bold text-on-primary">Submit</button></div> : null}</div> : null}
      {viewer ? <details className="text-sm"><summary className="cursor-pointer font-bold">Report this post</summary><div className="mt-2 grid gap-2 grid-cols-1"><select value={reportDraft.reason} onChange={(event) => setReportDraft({ ...reportDraft, reason: event.target.value })} className="rounded border p-2"><option value="fraud_scam">Fraud or scam</option><option value="fake_misleading_listing">Misleading information</option><option value="impersonation">Impersonation</option><option value="harassment_abuse">Harassment or abuse</option><option value="off_platform_contact">Off-platform contact</option><option value="spam">Spam</option><option value="other">Other</option></select>{reportDraft.reason === 'other' ? <input value={reportDraft.details} onChange={(event) => setReportDraft({ ...reportDraft, details: event.target.value })} className="rounded border p-2" placeholder="Explain briefly"/> : null}<button disabled={busy || reportDraft.reason === 'other' && !reportDraft.details.trim()} onClick={onReport} className="rounded border px-3 py-2 font-bold">Send report</button></div></details> : null}
    </div></article>;
}

function FollowingItems({ items, onOpen }: { onOpen: (post: Group07PublicPost) => void; items: Array<Record<string, unknown>> }) {
  if (!items.length) return <div className="rounded-xl border border-dashed bg-white p-8 text-center text-secondary">No followed updates are available. Follow public profiles or projects to receive current on-platform notices.</div>;
  return <section className="space-y-3">{items.map((item, index) => {
    const post = item.post && typeof item.post === 'object' ? item.post as Group07PublicPost : null;
    const property = item.property && typeof item.property === 'object' ? item.property as Record<string, unknown> : null;
    return <article key={String(item.id ?? index)} className="rounded-xl border bg-white p-4"><p className="text-xs font-bold uppercase tracking-widest text-secondary">{String(item.kind ?? 'Update').replaceAll('_', ' ')}</p>{post ? <div className="mt-2"><p className="font-bold">{post.author.name}</p><p className="mt-1">{post.caption}</p><button type="button" className="mt-2 inline-block font-bold text-primary underline" onClick={() => onOpen(post)}>Open post</button></div> : property ? <div className="mt-2"><Link className="font-black text-primary underline" to={`/properties/${encodeURIComponent(String(property.publicReference ?? property._id ?? ''))}`}>{String(property.title ?? 'Property update')}</Link><p className="mt-1 text-sm text-secondary">{String(item.title ?? property.location ?? '')}</p>{typeof item.milestone === 'string' ? <p className="mt-1 text-sm">{item.milestone}{typeof item.milestonePhase === 'string' ? ` · ${item.milestonePhase}` : ''}</p> : null}</div> : <p className="mt-2 text-sm">{String(item.title ?? 'A followed profile or project has an update.')}</p>}<time className="mt-2 block text-xs text-secondary">{typeof item.occurredAt === 'string' ? new Date(item.occurredAt).toLocaleString('en-GB') : ''}</time></article>;
  })}</section>;
}
