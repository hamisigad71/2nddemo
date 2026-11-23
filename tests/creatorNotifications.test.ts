// @ts-expect-error Node.js test types are not configured in this project.
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidCreatorAnnouncementName,
  resolveCreatorAnnouncementName,
  isGenericNewCreatorNotification,
  deduplicateNotifications,
} from '../src/lib/creatorNotifications';
import { supabase } from '../src/lib/supabase';
import { notifySubscribersOfNewCreator } from '../src/lib/db';

const originalFrom = supabase.from;

afterEach(() => {
  Object.defineProperty(supabase, 'from', {
    configurable: true,
    value: originalFrom,
  });
});

describe('creator notification name validation', () => {
  it('rejects generic or empty placeholder names and accepts real usernames', () => {
    assert.equal(isValidCreatorAnnouncementName(''), false);
    assert.equal(isValidCreatorAnnouncementName(null), false);
    assert.equal(isValidCreatorAnnouncementName(undefined), false);
    assert.equal(isValidCreatorAnnouncementName('New Creator'), false);
    assert.equal(isValidCreatorAnnouncementName('creator'), false);
    assert.equal(isValidCreatorAnnouncementName('VIP Creator'), false);
    assert.equal(isValidCreatorAnnouncementName('Verified Creator'), false);
    assert.equal(isValidCreatorAnnouncementName('Felishiah'), true);
    assert.equal(isValidCreatorAnnouncementName('timo'), true);
  });

  it('picks the first valid non-generic display name', () => {
    assert.equal(
      resolveCreatorAnnouncementName('New Creator', 'Creator', '  Felishiah  ', 'fallback'),
      'Felishiah',
    );
    assert.equal(
      resolveCreatorAnnouncementName('', 'New Creator', 'VIP Creator'),
      null,
    );
  });
});

describe('nameless notification filtering and deduplication', () => {
  it('detects nameless "New Creator Joined: New Creator!" spam while keeping real creators', () => {
    assert.equal(
      isGenericNewCreatorNotification({
        title: 'New Creator Joined: New Creator! ✨',
        message: 'New Creator has just joined The Gents DollHouse.',
        badge: 'New Creator',
      }),
      true,
    );

    assert.equal(
      isGenericNewCreatorNotification({
        title: 'New Creator Joined: Felishiah! ✨',
        message: 'Felishiah has just joined The Gents DollHouse.',
        badge: 'New Creator',
      }),
      false,
    );
  });

  it('drops nameless spam, collapses duplicate Felishiah alerts preferring the copy with an avatar, and preserves distinct items', () => {
    const cleaned = deduplicateNotifications([
      {
        id: 'uuid-generic-1',
        title: 'New Creator Joined: New Creator! ✨',
        message: 'New Creator has just joined The Gents DollHouse.',
        link: '/creator/user-anon-1',
        badge: 'New Creator',
        created_at: '2026-11-23T10:00:00Z',
      },
      {
        id: 'uuid-generic-2',
        title: 'New Creator Joined: New Creator! ✨',
        message: 'New Creator has just joined The Gents DollHouse.',
        link: '/creator/user-anon-2',
        badge: 'New Creator',
        created_at: '2026-11-23T09:55:00Z',
      },
      {
        id: 'uuid-felishiah-no-avatar',
        title: 'New Creator Joined: Felishiah! ✨',
        message: 'Felishiah has just joined The Gents DollHouse.',
        link: '/creator/felishiah-1',
        avatar: null,
        badge: 'New Creator',
        created_at: '2026-11-23T11:05:00Z',
      },
      {
        id: 'uuid-felishiah-with-avatar',
        title: 'New Creator Joined: Felishiah! ✨',
        message: 'Felishiah has just joined The Gents DollHouse.',
        link: '/creator/felishiah-1',
        avatar: 'https://cdn.example.com/felishiah.jpg',
        badge: 'New Creator',
        created_at: '2026-11-23T11:00:00Z',
      },
      {
        id: 'uuid-ppv-dup-1',
        title: 'PPV Unlocked',
        message: 'You unlocked exclusive PPV content from annahloon.',
        link: '/user',
        created_at: '2026-11-23T08:02:00Z',
      },
      {
        id: 'uuid-ppv-dup-2',
        title: 'PPV Unlocked',
        message: 'You unlocked exclusive PPV content from annahloon.',
        link: '/user',
        created_at: '2026-11-23T08:00:00Z',
      },
      {
        id: 'uuid-other-creator',
        title: 'New Creator Joined: Timo! ✨',
        message: 'Timo has just joined The Gents DollHouse.',
        link: '/creator/timo-1',
        avatar: 'https://cdn.example.com/timo.jpg',
        badge: 'New Creator',
        created_at: '2026-11-23T07:00:00Z',
      },
    ]);

    assert.equal(cleaned.length, 3);
    assert.equal(cleaned[0]?.id, 'uuid-felishiah-with-avatar');
    assert.equal(cleaned[1]?.id, 'uuid-ppv-dup-1');
    assert.equal(cleaned[2]?.id, 'uuid-other-creator');
  });
});

describe('notifySubscribersOfNewCreator', () => {
  it('skips broadcasting when resolved name is generic or empty', async () => {
    let insertedToNotifications = false;

    Object.defineProperty(supabase, 'from', {
      configurable: true,
      value: (table: string) => {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain,
          ilike: () => chain,
          gte: () => chain,
          limit: () => chain,
          insert: () => {
            if (table === 'notifications') insertedToNotifications = true;
            return Promise.resolve({ error: null });
          },
          maybeSingle: () =>
            Promise.resolve({
              data: { name: '', display_name: 'Creator', email: null, avatar: null },
              error: null,
            }),
          then: (resolve: (res: { data: any; error: null }) => unknown) =>
            Promise.resolve({ data: [], error: null }).then(resolve),
        };
        return chain;
      },
    });

    await notifySubscribersOfNewCreator('creator-missing-name', 'New Creator', null);
    assert.equal(insertedToNotifications, false);
  });
});
