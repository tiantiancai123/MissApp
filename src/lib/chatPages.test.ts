import { describe, expect, it, vi } from 'vitest';
import { loadChatPage, mergeChatMessages } from './chatPages';
import type { Message } from './matchApi';
function row(id: string, created_at: string, body = '同一内容'): Message { return { id, created_at, body, match_id:'thread',sender_id:'user',sender_name:null,sender_avatar:null,localStatus:'sent' }; }
describe('chat pages', () => {
  it('merges acknowledgements by id, keeps equal text messages distinct and preserves profile', () => {
    const local={...row('a','2026-10-21T10:00:00.000Z'),sender_name:'小明',localStatus:'sending' as const};
    const result=mergeChatMessages([local],[row('a','2026-10-21T10:00:00+00:00'),row('b','2026-10-21T10:00:01+00:00')]);
    expect(result).toHaveLength(2); expect(result[0]).toMatchObject({id:'a',localStatus:'sent',sender_name:'小明'});
  });
  it('orders mixed timezone notation and same-millisecond microseconds correctly', () => {
    const result=mergeChatMessages([], [row('a','2026-10-21T10:00:00.123900+00:00'),row('b','2026-10-21T10:00:00.123100Z'),row('c','2026-10-21T18:00:01+08:00')]);
    expect(result.map(x=>x.id)).toEqual(['b','a','c']);
  });
  it('sends both parts of the cursor and a bounded page limit', async () => {
    const rpc=vi.fn().mockResolvedValue({data:[],error:null});
    await loadChatPage({rpc} as never,'weekend','thread','before',{id:'m',created_at:'2026-10-21T10:00:00Z'});
    expect(rpc).toHaveBeenCalledWith('rpc_chat_page',expect.objectContaining({p_before_id:'m',p_limit:40,p_after:null}));
  });
  it('does not fall back to loading unrestricted history on RPC errors',async () => {
    const failure=new Error('denied'); const rpc=vi.fn().mockResolvedValue({error:failure});
    await expect(loadChatPage({rpc} as never,'friend','thread')).rejects.toBe(failure);
  });
});
