import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GuardVoiceAutoPlayer from './GuardVoiceAutoPlayer';

const transport = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  insert: undefined as undefined | ((payload: { new: Record<string, unknown> }) => void),
  filter: '',
  remove: vi.fn(),
  play: vi.fn().mockResolvedValue(undefined),
  query: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: () => {
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'gte', 'order', 'limit']) builder[method] = () => builder;
    builder.then = (resolve: (value: unknown) => void) => {
      transport.query();
      return Promise.resolve({ data: [...transport.rows], error: null }).then(resolve);
    };
    return builder;
  },
  channel: () => {
    const channel = {
      on: (_event: string, config: { filter: string }, callback: typeof transport.insert) => {
        transport.filter = config.filter; transport.insert = callback; return channel;
      },
      subscribe: (callback: (state: string) => void) => { callback('SUBSCRIBED'); return channel; },
    };
    return channel;
  },
  removeChannel: transport.remove,
  storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'https://example.invalid/test-audio' } }) }) },
} }));

describe('recording realtime playback', () => {
  beforeEach(() => {
    vi.clearAllMocks(); localStorage.clear(); transport.rows = [];
    vi.stubGlobal('Audio', class {
      play = transport.play;
      pause = vi.fn();
      onended = null;
      onerror = null;
    });
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('uses company-filtered inserts, refetches authorized audio, and never plays duplicate deliveries', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(<QueryClientProvider client={client}><GuardVoiceAutoPlayer companyId='company-a' siteId='site-a' siteName={() => 'Site A'} /></QueryClientProvider>);
    await waitFor(() => expect(transport.query).toHaveBeenCalledTimes(2));
    expect(transport.filter).toBe('company_id=eq.company-a');
    const baseline = transport.query.mock.calls.length;
    act(() => transport.insert?.({ new: { company_id: 'company-b', site_id: 'site-a', media_type: 'audio' } }));
    act(() => transport.insert?.({ new: { company_id: 'company-a', site_id: 'site-b', media_type: 'audio' } }));
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(transport.query).toHaveBeenCalledTimes(baseline);
    transport.rows = [{ id: 'voice-a', company_id: 'company-a', site_id: 'site-a', media_type: 'audio', storage_path: 'test/audio.wav', created_at: new Date(Date.now() + 1000).toISOString() }];
    act(() => transport.insert?.({ new: transport.rows[0] }));
    await waitFor(() => expect(transport.play).toHaveBeenCalledTimes(1));
    act(() => { transport.insert?.({ new: transport.rows[0] }); transport.insert?.({ new: transport.rows[0] }); });
    await waitFor(() => expect(transport.query.mock.calls.length).toBe(baseline + 2));
    expect(transport.play).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(transport.remove).toHaveBeenCalledTimes(1);
    client.clear();
  });
});