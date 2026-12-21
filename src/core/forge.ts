// One face for GitHub and GitLab: checks of a commit, why one failed, and pull / merge requests.
// No `vscode` import.
import { fetchChecks, fetchFailureDetail, type CheckItem, type ChecksResult, type FailureDetail, type Requester } from './checks';
import { compareUrl, createPullRequest, currentLogin, findPullRequest, listOpenPullRequests, type CreateResult, type PrLookup, type PullRequest } from './pullRequests';
import {
  createMergeRequest,
  currentGitlabLogin,
  fetchGitlabChecks,
  fetchGitlabFailureDetail,
  findMergeRequest,
  listOpenMergeRequests,
  newMergeRequestUrl,
} from './gitlab';
import { webUrl, type Remote } from './ciRuns';

export interface ForgeApi {
  checks(sha: string): Promise<ChecksResult>;
  failure(item: CheckItem): Promise<FailureDetail>;
  findPr(branch: string): Promise<PrLookup>;
  createPr(pr: { title: string; body: string; head: string; base: string }): Promise<CreateResult>;
  listOpen(): Promise<PullRequest[] | null>;
  login(): Promise<string | null>;
}

export function forgeApi(remote: Remote, request: Requester): ForgeApi {
  const { slug } = remote;
  if (remote.forge === 'gitlab') {
    return {
      checks: (sha) => fetchGitlabChecks(request, slug, sha),
      failure: (item) => fetchGitlabFailureDetail(request, slug, item),
      findPr: (branch) => findMergeRequest(request, slug, branch),
      createPr: (pr) => createMergeRequest(request, slug, pr),
      listOpen: () => listOpenMergeRequests(request, slug),
      login: () => currentGitlabLogin(request),
    };
  }
  return {
    checks: (sha) => fetchChecks(request, slug, sha),
    failure: (item) => fetchFailureDetail(request, slug, item),
    findPr: (branch) => findPullRequest(request, slug, branch),
    createPr: (pr) => createPullRequest(request, slug, pr),
    listOpen: () => listOpenPullRequests(request, slug),
    login: () => currentLogin(request),
  };
}

/** The page for opening a pull / merge request from `branch` into `base`. */
export function newPrUrl(remote: Remote, base: string, branch: string): string {
  return remote.forge === 'gitlab' ? newMergeRequestUrl(remote.host, remote.slug, base, branch) : compareUrl(remote.slug, base, branch);
}

/** The project's list of pull / merge requests. */
export function prListUrl(remote: Remote): string {
  return `${webUrl(remote)}/${remote.forge === 'gitlab' ? '-/merge_requests' : 'pulls'}`;
}
