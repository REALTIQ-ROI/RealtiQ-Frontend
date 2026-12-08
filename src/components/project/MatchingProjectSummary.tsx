import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { projectService, type ProjectListResponse } from '../../services/projectService';
import ProjectCard from './ProjectCard';

export default function MatchingProjectSummary({ params }: { params: URLSearchParams }) {
  const { activeProfile } = useAuth();
  const query = new URLSearchParams(params);
  query.set('page', '1'); query.set('limit', '1'); query.set('queryVersion', 'canonical-v1');
  const queryKey = query.toString();
  const identity = `${activeProfile?.id ?? ''}:${queryKey}`;
  const [result, setResult] = useState<{ identity: string; data: ProjectListResponse } | null>(null);
  const eligible = !params.has('reference') && !params.has('exactReference') && Number(params.get('page') ?? 1) === 1;
  useEffect(() => {
    if (!eligible) return;
    const controller = new AbortController();
    void projectService.listProjects(new URLSearchParams(queryKey), controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult({ identity, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult(null); });
    return () => controller.abort();
  }, [identity, queryKey, eligible]);
  const data = eligible && result?.identity === identity ? result.data : null;
  const project = data?.projects[0];
  if (!data || !project || (project.matchingUnitCount ?? project.availableUnits) <= 0) return null;
  return <section aria-label="Matching development" className="mb-5 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-bold">Development matching this search</h2><Link to={`/projects?${params}`} className="text-xs font-bold text-primary underline">Explore {data.total} {data.total === 1 ? 'project' : 'projects'}</Link></div>
    <ProjectCard project={project} horizontal />
  </section>;
}
