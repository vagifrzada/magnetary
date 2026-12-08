import bcrypt from 'bcryptjs';

export function hashPassword(pw: string, cost = 12): Promise<string> {
  return bcrypt.hash(pw, cost);
}

export function verifyPassword(pw: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pw, hash);
}
