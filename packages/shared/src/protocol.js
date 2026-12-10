import { z } from 'zod';
import { ROOM_COLOR_KEYS } from './palette.js';

export const PROTOCOL_VERSION = 1;
export const MAX_FRAME_BYTES = 64 * 1024;
export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_DISPLAY_NAME_LENGTH = 40;

/** @typedef {{ v: 1, type: string, requestId: string | null, payload: Record<string, unknown> }} Frame */

export const uuidSchema = z.string().uuid();
export const roomIdSchema = uuidSchema;
export const requestIdSchema = z.string().min(1).max(128);
export const clientMessageIdSchema = uuidSchema;
export const roleSchema = z.enum(['owner', 'moderator', 'member']);
export const roomColorKeySchema = z.enum(/** @type {[string, ...string[]]} */ (ROOM_COLOR_KEYS));

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, 'Display name must be at least 2 characters.')
  .max(MAX_DISPLAY_NAME_LENGTH, 'Display name is too long.')
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} ._'’-]*$/u, 'Use letters, numbers, spaces and simple punctuation.');

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address.').max(254);

export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(128, 'Password is too long.');

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const updateProfileSchema = z.object({ displayName: displayNameSchema });

export const messageBodySchema = z
  .string()
  .min(1, 'Message cannot be empty.')
  .max(MAX_MESSAGE_LENGTH, `Messages are limited to ${MAX_MESSAGE_LENGTH} characters.`)
  .refine((value) => value.trim().length > 0, 'Message cannot be empty.');

export const roomNameSchema = z
  .string()
  .trim()
  .min(1, 'Room name is required.')
  .max(64, 'Room name is too long.');

export const roomDescriptionSchema = z.string().trim().max(280, 'Description is too long.');

export const createRoomSchema = z.object({
  name: roomNameSchema,
  description: roomDescriptionSchema.optional().default(''),
  visibility: z.enum(['public', 'private']),
  colorKey: roomColorKeySchema,
});

export const updateRoomSchema = z
  .object({
    name: roomNameSchema.optional(),
    description: roomDescriptionSchema.optional(),
    colorKey: roomColorKeySchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update.');

export const createInviteSchema = z.object({
  expiresInMinutes: z.number().int().min(5).max(10_080).default(1440),
});

export const paginationSchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const changesQuerySchema = z.object({
  afterRevision: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Search needs at least 2 characters.').max(100),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const readUpdateSchema = z.object({
  seq: z.number().int().min(0),
});

export const removeMemberSchema = z.object({
  reason: z.string().trim().max(200).optional(),
});

export const updateRoleSchema = z.object({ role: z.enum(['moderator', 'member']) });

export const inviteTokenSchema = z
  .string()
  .min(20)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid invite token.');

/** Client -> server frames. */
export const clientFrameSchema = z.discriminatedUnion('type', [
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('room.subscribe'),
    requestId: requestIdSchema,
    payload: z.object({ roomId: roomIdSchema }),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('message.send'),
    requestId: requestIdSchema,
    payload: z.object({
      roomId: roomIdSchema,
      clientMessageId: clientMessageIdSchema,
      body: messageBodySchema,
    }),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('message.edit'),
    requestId: requestIdSchema,
    payload: z.object({
      roomId: roomIdSchema,
      messageId: uuidSchema,
      body: messageBodySchema,
    }),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('message.delete'),
    requestId: requestIdSchema,
    payload: z.object({ roomId: roomIdSchema, messageId: uuidSchema }),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('typing.start'),
    requestId: requestIdSchema,
    payload: z.object({ roomId: roomIdSchema }),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('typing.stop'),
    requestId: requestIdSchema,
    payload: z.object({ roomId: roomIdSchema }),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('read.update'),
    requestId: requestIdSchema,
    payload: z.object({ roomId: roomIdSchema, seq: z.number().int().min(0) }),
  }),
]);

export const clientEventTypes = /** @type {const} */ ([
  'room.subscribe',
  'message.send',
  'message.edit',
  'message.delete',
  'typing.start',
  'typing.stop',
  'read.update',
]);

export const serverEventTypes = /** @type {const} */ ([
  'ack',
  'error',
  'message.created',
  'message.updated',
  'message.deleted',
  'presence.changed',
  'typing.changed',
  'membership.changed',
]);

export const userSummarySchema = z.object({
  id: uuidSchema,
  displayName: z.string(),
  avatarInitials: z.string(),
});

export const messageSchema = z.object({
  id: uuidSchema,
  roomId: uuidSchema,
  seq: z.number().int().positive(),
  sender: userSummarySchema,
  clientMessageId: clientMessageIdSchema.nullable(),
  body: z.string(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  revision: z.number().int().positive(),
});

export const serverFrameSchema = z.object({
  v: z.literal(PROTOCOL_VERSION),
  type: z.enum(serverEventTypes),
  requestId: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
});

export const messageCreatedSchema = z.object({
  message: messageSchema,
  revision: z.number().int().positive(),
});

export const messageUpdatedSchema = messageCreatedSchema;
export const messageDeletedSchema = messageCreatedSchema;

export const presenceChangedSchema = z.object({
  roomId: uuidSchema,
  userId: uuidSchema,
  displayName: z.string(),
  online: z.boolean(),
  onlineCount: z.number().int().min(0),
});

export const typingChangedSchema = z.object({
  roomId: uuidSchema,
  userId: uuidSchema,
  displayName: z.string(),
  typing: z.boolean(),
  expiresAt: z.string(),
});

export const membershipChangedSchema = z.object({
  roomId: uuidSchema,
  userId: uuidSchema,
  role: roleSchema.nullable(),
  action: z.enum(['joined', 'left', 'removed', 'role_changed']),
  actorId: uuidSchema.nullable(),
});

/**
 * Parse untrusted input into a client frame.
 * @param {unknown} input
 * @returns {ReturnType<typeof clientFrameSchema.safeParse>}
 */
export function parseClientFrame(input) {
  return /** @type {any} */ (clientFrameSchema.safeParse(input));
}
