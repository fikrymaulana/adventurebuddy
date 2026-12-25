import {
  childProfileResponseSchema,
  childHistorySchema,
  type ChildPreferences,
  currentUserResponseSchema,
  type AgeBand,
} from '@adventure-buddy/contracts';
import { z } from 'zod';
import { apiRequest } from './client.ts';

const childListSchema = z.object({ items: z.array(childProfileResponseSchema) });

export const getCurrentUser = (signal?: AbortSignal) =>
  apiRequest('/api/v1/auth/me', {
    schema: currentUserResponseSchema,
    ...(signal ? { signal } : {}),
  });

export const register = (email: string, password: string) =>
  apiRequest('/api/v1/auth/register', {
    method: 'POST',
    body: { email, password },
    schema: currentUserResponseSchema,
  });

export const login = (email: string, password: string) =>
  apiRequest('/api/v1/auth/login', {
    method: 'POST',
    body: { email, password },
    schema: currentUserResponseSchema,
  });

export const logout = () => apiRequest('/api/v1/auth/logout', { method: 'POST' });

export const listChildren = () => apiRequest('/api/v1/children', { schema: childListSchema });

export const createChild = (nickname: string, ageBand: AgeBand) =>
  apiRequest('/api/v1/children', {
    method: 'POST',
    body: { nickname, ageBand },
    schema: childProfileResponseSchema,
  });

export const deleteChild = (childId: string) =>
  apiRequest(`/api/v1/children/${encodeURIComponent(childId)}`, { method: 'DELETE' });

export const getHistory = (id: string) =>
  apiRequest('/api/v1/children/' + encodeURIComponent(id) + '/history', {
    schema: childHistorySchema,
  });
export const savePreferences = (id: string, preferences: ChildPreferences) =>
  apiRequest('/api/v1/children/' + encodeURIComponent(id), {
    method: 'PATCH',
    body: { preferences },
    schema: childProfileResponseSchema,
  });
