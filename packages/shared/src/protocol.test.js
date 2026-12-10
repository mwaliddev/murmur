import { describe, expect, it } from 'vitest';
import {
  avatarInitials,
  contrastRatio,
  createRoomSchema,
  linkifySegments,
  messageBodySchema,
  parseClientFrame,
  passwordSchema,
  roomColor,
  ROOM_COLORS,
  ROOM_COLOR_KEYS,
  signupSchema,
  roomCssVariables,
} from './index.js';

describe('identity schemas', () => {
  it('normalises email addresses and trims display names', () => {
    const parsed = signupSchema.parse({
      email: '  Ada@Example.COM ',
      password: 'correct horse battery staple',
      displayName: '  Ada Lovelace  ',
    });
    expect(parsed.email).toBe('ada@example.com');
    expect(parsed.displayName).toBe('Ada Lovelace');
  });

  it('rejects weak passwords and unsafe display names', () => {
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(signupSchema.safeParse({
      email: 'ada@example.com',
      password: 'correct horse battery staple',
      displayName: '<script>alert(1)</script>',
    }).success).toBe(false);
  });

  it('produces readable avatar initials', () => {
    expect(avatarInitials('1234', 'Ada Lovelace')).toBe('AL');
    expect(avatarInitials('abcd', 'Ada')).toBe('AD');
    expect(avatarInitials('wxyz', '')).toBe('WX');
  });
});

describe('message validation', () => {
  it('rejects whitespace-only messages', () => {
    expect(messageBodySchema.safeParse('   ').success).toBe(false);
    expect(messageBodySchema.safeParse('hello').success).toBe(true);
  });

  it('linkifies only http(s) URLs and keeps trailing punctuation as text', () => {
    const segments = linkifySegments('See https://example.com/docs, then ask.');
    expect(segments).toEqual([
      { type: 'text', value: 'See ' },
      { type: 'link', value: 'https://example.com/docs' },
      { type: 'text', value: ',' },
      { type: 'text', value: ' then ask.' },
    ]);
    expect(linkifySegments('javascript:alert(1)')).toEqual([
      { type: 'text', value: 'javascript:alert(1)' },
    ]);
  });
});

describe('room palette', () => {
  it('keeps every accent and soft pair at WCAG AA', () => {
    for (const color of ROOM_COLORS) {
      for (const theme of /** @type {const} */ (['light', 'dark'])) {
        const variant = color[theme];
        expect(contrastRatio(variant.accent, variant.onAccent)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(variant.soft, variant.onSoft)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('falls back to indigo for unknown room colours', () => {
    expect(roomColor('not-a-colour').key).toBe('indigo');
    expect(roomCssVariables('teal', 'dark')['--room-accent']).toBe('#5eead4');
    expect(createRoomSchema.safeParse({
      name: 'Design',
      visibility: 'private',
      colorKey: ROOM_COLOR_KEYS[0],
    }).success).toBe(true);
  });
});

describe('client frames', () => {
  const roomId = '6f38c9a1-0f45-4a1c-8b5e-7a4b3c2d1e0f';

  it('accepts a valid send frame', () => {
    const parsed = parseClientFrame({
      v: 1,
      type: 'message.send',
      requestId: 'req-1',
      payload: {
        roomId,
        clientMessageId: 'c6f4b28c-6a25-4f0a-9d6a-3e8f1c2b4a5d',
        body: 'Hello there',
      },
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects oversized payload fields and unknown event types', () => {
    expect(parseClientFrame({
      v: 1,
      type: 'message.send',
      requestId: 'req-1',
      payload: {
        roomId,
        clientMessageId: 'c6f4b28c-6a25-4f0a-9d6a-3e8f1c2b4a5d',
        body: 'x'.repeat(4001),
      },
    }).success).toBe(false);
    expect(parseClientFrame({ v: 1, type: 'room.nuke', requestId: 'x', payload: {} }).success).toBe(false);
  });

  it('requires a protocol version', () => {
    expect(parseClientFrame({ type: 'typing.start', requestId: 'x', payload: { roomId } }).success).toBe(false);
  });
});
