import type {
  AiAnswer,
  Analytics,
  AuditEntry,
  AuthConfig,
  HeadDashboard,
  Integrations,
  Leave,
  LeaveAdvice,
  Member,
  MemberSuggestion,
  MyWork,
  SearchResult,
  Session,
  Ticket,
  TicketDetail,
  Insights,
} from '@hub/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError, get, setCsrfToken } from './api';

export const keys = {
  config: ['auth-config'] as const,
  session: ['session'] as const,
  team: ['dashboard', 'team'] as const,
  me: ['dashboard', 'me'] as const,
  tickets: (filter: Record<string, string>) => ['tickets', filter] as const,
  ticket: (id: string) => ['ticket', id] as const,
  people: ['people'] as const,
  leave: (from: string, to: string) => ['leave', from, to] as const,
  integrations: ['integrations'] as const,
  search: (q: string) => ['search', q] as const,
  audit: ['audit'] as const,
  advice: (from: string, to: string) => ['leave', 'advice', from, to] as const,
  analytics: (days: number) => ['analytics', days] as const,
  suggestions: ['people', 'suggestions'] as const,
  insights: ['dashboard', 'insights'] as const,
};

export const useInsights = () =>
  useQuery({ queryKey: keys.insights, queryFn: () => get<Insights>('/api/v1/insights') });

export const useLeaveAdvice = (from: string, to: string, enabled: boolean) =>
  useQuery({
    queryKey: keys.advice(from, to),
    queryFn: () =>
      get<LeaveAdvice>(
        `/api/v1/leave/advice?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
    enabled: enabled && Boolean(from && to) && to >= from,
    staleTime: 30_000,
  });

export const useAnalytics = (days: number) =>
  useQuery({
    queryKey: keys.analytics(days),
    queryFn: () => get<Analytics>(`/api/v1/analytics?days=${String(days)}`),
  });

export const useMemberSuggestions = (enabled: boolean) =>
  useQuery({
    queryKey: keys.suggestions,
    queryFn: () => get<MemberSuggestion[]>('/api/v1/people/suggestions'),
    enabled,
  });

export const askHub = (question: string) => api<AiAnswer>('POST', '/api/v1/ai/ask', { question });

export const useAuthConfig = () =>
  useQuery({
    queryKey: keys.config,
    queryFn: () => get<AuthConfig>('/api/v1/auth/config'),
    staleTime: Infinity,
  });

export const useSession = () =>
  useQuery({
    queryKey: keys.session,
    queryFn: async () => {
      try {
        const s = await get<Session>('/api/v1/auth/session');
        setCsrfToken(s.csrfToken);
        return s;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          setCsrfToken(null);
          return null;
        }
        throw error;
      }
    },
    staleTime: 5 * 60_000,
  });

export const useTeamDashboard = (enabled: boolean) =>
  useQuery({
    queryKey: keys.team,
    queryFn: () => get<HeadDashboard>('/api/v1/dashboard/team'),
    enabled,
  });
export const useMyWork = () =>
  useQuery({ queryKey: keys.me, queryFn: () => get<MyWork>('/api/v1/dashboard/me') });

export const useTickets = (filter: Record<string, string>) =>
  useQuery({
    queryKey: keys.tickets(filter),
    queryFn: () => get<Ticket[]>(`/api/v1/tickets?${new URLSearchParams(filter).toString()}`),
  });
export const useTicket = (id: string | null) =>
  useQuery({
    queryKey: keys.ticket(id ?? ''),
    queryFn: () => get<TicketDetail>(`/api/v1/tickets/${id ?? ''}`),
    enabled: Boolean(id),
  });

export const usePeople = () =>
  useQuery({ queryKey: keys.people, queryFn: () => get<Member[]>('/api/v1/people') });
export const useLeave = (from: string, to: string) =>
  useQuery({
    queryKey: keys.leave(from, to),
    queryFn: () => get<Leave[]>(`/api/v1/leave?from=${from}&to=${to}`),
  });
export const useIntegrations = (enabled: boolean) =>
  useQuery({
    queryKey: keys.integrations,
    queryFn: () => get<Integrations>('/api/v1/integrations'),
    enabled,
  });
export const useSearch = (q: string) =>
  useQuery({
    queryKey: keys.search(q),
    queryFn: () => get<SearchResult>(`/api/v1/search?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
  });
export const useAudit = () =>
  useQuery({ queryKey: keys.audit, queryFn: () => get<AuditEntry[]>('/api/v1/audit') });

export { api };
