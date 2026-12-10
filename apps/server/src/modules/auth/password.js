import { hash, verify, Algorithm } from '@node-rs/argon2';

// OWASP Argon2id baseline: 19 MiB memory, 2 iterations, 1 lane.
const OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

/** @param {string} password */
export function hashPassword(password) {
  return hash(password, OPTIONS);
}

/**
 * @param {string} passwordHash
 * @param {string} password
 */
export async function verifyPassword(passwordHash, password) {
  try {
    return await verify(passwordHash, password, OPTIONS);
  } catch {
    return false;
  }
}
